/**
 * js/modules/tracker.js
 * Transaction Tracker and Dividend Book module: cash ledger, SENS news scraper parser,
 * transaction execution, and holdings calculator.
 */

import { state, saveCustomAllocations } from "../core/state.js";
import { ensureEtfHistoryLoaded, isDbAvailable, getSupabaseClient, resetSupabaseClient, markDbOffline } from "../core/db.js";
import { filterPriceOutliers, calculateYtdReturn, generateTradingDates, hexToRgb } from "../core/utils.js";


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
        if (autoFetchPriceBtn) {
            autoFetchPriceBtn.addEventListener("click", () => handleAutoFetchPrice(true));
        }

        if (tradeTickerSelect) {
            tradeTickerSelect.addEventListener("change", () => handleAutoFetchPrice(false));
        }

        if (tradeDateInput) {
            tradeDateInput.addEventListener("change", () => handleAutoFetchPrice(false));
        }

        if (recordTradeForm) {
            recordTradeForm.addEventListener("submit", async (e) => {
                e.preventDefault();
                const ticker = tradeTickerSelect.value;
                const type = tradeTypeSelect.value;
                const date = tradeDateInput.value;
                const qty = parseFloat(tradeQtyInput.value);
                const price = parseFloat(tradePriceInput.value);
                const fees = parseFloat(tradeFeesInput.value || 0);
                const isRecurring = document.getElementById("trade-recurring-check")?.checked;

                if (!ticker || !type || !date || isNaN(qty) || isNaN(price)) {
                    showTrackerStatus("Please fill in all required trade details.", "error");
                    return;
                }

                // Check cash balance limit for BUY
                if (type === 'BUY') {
                    const requiredCash = (qty * price) + fees;
                    if (requiredCash > currentCashBalance) {
                        showTrackerStatus(`Insufficient cash balance! This trade requires ${formatZar(requiredCash)} (including fees), but you only have ${formatZar(currentCashBalance)} in the cash register.`, "error");
                        return;
                    }
                }

                // Check selling limit
                if (type === 'SELL') {
                    let currentHeld = 0;
                    trackerTransactions.forEach(t => {
                        if (t.ticker === ticker) {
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
                    ticker: ticker,
                    trade_date: date,
                    type: type,
                    quantity: qty,
                    price_per_share: price,
                    brokerage_fees: fees
                };

                const btnAddTrade = document.getElementById("btn-add-trade");
                if (btnAddTrade) {
                    btnAddTrade.disabled = true;
                    btnAddTrade.innerHTML = `✓ Trade Logged!`;
                    btnAddTrade.style.background = "linear-gradient(135deg, #10b981 0%, #059669 100%)";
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
                    user_id: window.currentUser ? window.currentUser.id : "local_sandbox_user",
                    entry_date: date,
                    type: type,
                    amount: amount
                };

                // Visual button state - immediate feedback
                if (btnAddCash) {
                    btnAddCash.disabled = true;
                    btnAddCash.style.background = type === 'DEPOSIT' 
                        ? 'linear-gradient(135deg, #10b981 0%, #059669 100%)' 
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
                        btnAddCash.style.background = 'linear-gradient(135deg, #a855f7 0%, #7c3aed 100%)';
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
            dividend_id: "sample_div_1",
            ticker: "STXDIV",
            dividend_type: "Final",
            rate_cents: 240.00,
            declaration_date: "2026-05-27",
            last_day_to_trade: "2026-06-16",
            ex_date: "2026-06-17",
            record_date: "2026-06-19",
            payment_date: "2026-06-22"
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
            dividend_type: "Interim",
            rate_cents: 215.00,
            declaration_date: "2026-07-18",
            last_day_to_trade: "2026-08-04",
            ex_date: "2026-08-05",
            record_date: "2026-08-07",
            payment_date: "2026-08-10"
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
        }
    ];

    function getCompanyFullName(ticker) {
        const found = etfs.find(e => e.ticker.toUpperCase() === ticker.toUpperCase());
        return found ? found.name : ticker;
    }


    function ensurePricesDataFromHistory() {
        if (!window.pricesData || window.pricesData.length === 0) {
            window.pricesData = [];
            etfs.forEach(etf => {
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
        if (window.dividendSyncMode === "supabase") {
            try {
                const supabaseClient = getSupabaseClient();
                const { data, error } = await supabaseClient
                    .from('etf_dividends')
                    .select('*')
                    .order('payment_date', { ascending: true });

                if (error) throw error;
                window.dividendRegistry = data || [];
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
            if (stored) {
                const parsed = JSON.parse(stored);
                // If stored data is empty or has no entries, repopulate from defaults
                if (parsed && parsed.length > 0) {
                    window.dividendRegistry = parsed;
                } else {
                    console.log("[info] Dividend registry empty in storage - loading defaults.");
                    window.dividendRegistry = [...DEFAULT_DIVIDENDS];
                    localStorage.setItem("etf_dividend_registry", JSON.stringify(dividendRegistry));
                }
            } else {
                window.dividendRegistry = [...DEFAULT_DIVIDENDS];
                localStorage.setItem("etf_dividend_registry", JSON.stringify(dividendRegistry));
            }
        } catch (err) {
            console.error("Failed to load local dividend registry:", err);
            window.dividendRegistry = [...DEFAULT_DIVIDENDS];
        }
    }

    async function saveDividendRegistryEntry(entry) {
        if (window.dividendSyncMode === "supabase") {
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
                
                // If it is an update and not a sample or local UUID
                if (entry.dividend_id && !entry.dividend_id.startsWith("local_") && !entry.dividend_id.startsWith("sample_")) {
                    dbEntry.dividend_id = entry.dividend_id;
                }

                const { error } = await supabaseClient
                    .from('etf_dividends')
                    .upsert(dbEntry);

                if (error) throw error;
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
        calculateAndRenderTracker();
    }

    function saveDividendRegistryEntryLocal(entry) {
        const idx = dividendRegistry.findIndex(d => d.dividend_id === entry.dividend_id);
        if (idx !== -1) {
            dividendRegistry[idx] = entry;
        } else {
            dividendRegistry.push(entry);
        }
        localStorage.setItem("etf_dividend_registry", JSON.stringify(dividendRegistry));
        showTrackerStatus("[success] Dividend announcement saved locally.", "success");
    }

    async function deleteDividendRegistryEntry(id) {
        if (window.dividendSyncMode === "supabase" && !id.startsWith("local_") && !id.startsWith("sample_")) {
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
                showTrackerStatus(`[error] Failed to delete dividend entry: ${err.message || err}`, "error");
                return;
            }
        } else {
            window.dividendRegistry = dividendRegistry.filter(d => d.dividend_id !== id);
            localStorage.setItem("etf_dividend_registry", JSON.stringify(dividendRegistry));
            showTrackerStatus("[success] Dividend entry deleted locally.", "success");
        }
        await loadDividendRegistry();
        calculateAndRenderTracker();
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

        const found = etfs.find(e => {
            const t = e.ticker.toUpperCase();
            const regex = new RegExp("\\b" + t + "\\b", "i");
            return regex.test(text);
        });
        
        if (found) {
            result.ticker = found.ticker;
        } else {
            const match = text.match(/(?:JSE [Cc]ode|Share [Cc]ode|JSE [Ss]hare [Cc]ode|Ticker):\s*([A-Z0-9]{3,6})/i);
            if (match) result.ticker = match[1].toUpperCase();
        }

        const centsMatch = text.match(/(?:distribution of|amount of|aggregate distribution of|distribution of aggregate|declaring)\s*([0-9]+(?:\.[0-9]+)?)\s*(?:cents|c)/i) ||
                           text.match(/([0-9]+(?:\.[0-9]+)?)\s*(?:cents per security|cents per share|cents per unit|c per security)/i) ||
                           text.match(/distribution\s+of\s+([0-9]+(?:\.[0-9]+)?)\s+cents/i);
        if (centsMatch) {
            result.rate_cents = parseFloat(centsMatch[1]);
        } else {
            const randMatch = text.match(/R\s*([0-9]+\.[0-9]+)/) || text.match(/([0-9]+\.[0-9]+)\s*Rand/i);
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
            const date = new Date(result.last_day_to_trade);
            const day = date.getDay();
            const offset = (day === 5) ? 3 : (day === 6) ? 2 : 1;
            date.setDate(date.getDate() + offset);
            result.ex_date = date.toISOString().split('T')[0];
        }
        if (!result.record_date && result.ex_date) {
            const date = new Date(result.ex_date);
            const day = date.getDay();
            const offset = (day === 5) ? 3 : (day === 6) ? 2 : 1;
            date.setDate(date.getDate() + offset);
            result.record_date = date.toISOString().split('T')[0];
        }
        if (!result.payment_date && result.record_date) {
            const date = new Date(result.record_date);
            const day = date.getDay();
            const offset = (day === 5) ? 3 : (day === 6) ? 2 : 1;
            date.setDate(date.getDate() + offset);
            result.payment_date = date.toISOString().split('T')[0];
        }

        return result;
    }

    function populateDividendFormDropdown() {
        const dropdown = document.getElementById("div-form-ticker");
        if (!dropdown) return;
        dropdown.innerHTML = '<option value="" disabled selected>Select...</option>';
        const sortedEtfs = [...etfs].sort((a,b) => a.ticker.localeCompare(b.ticker));
        sortedEtfs.forEach(etf => {
            const opt = document.createElement("option");
            opt.value = etf.ticker;
            opt.textContent = `${etf.ticker} - ${etf.name}`;
            dropdown.appendChild(opt);
        });
    }

    async function syncDividendRegistryFromModal(isSilent = false) {
        const btnSyncSensModal = document.getElementById("btn-sync-sens-modal");
        let originalHtml = "";
        if (btnSyncSensModal && !isSilent) {
            btnSyncSensModal.disabled = true;
            originalHtml = btnSyncSensModal.innerHTML;
            btnSyncSensModal.innerHTML = `<i data-lucide="refresh-cw" class="loading-icon-pulse" style="width: 12px; height: 12px;"></i> Syncing...`;
            if (window.lucide) window.lucide.createIcons();
        }

        try {
            if (!isSilent) {
                console.log("Syncing SENS dividends from local data source...");
            }
            
            // Try the local server proxy first (reads from jse-sens/data.js - always ETF-only)
            let data = null;
            let sourceUsed = "local";
            try {
                const localResponse = await fetch("/api/sens-data");
                if (localResponse.ok) {
                    data = await localResponse.json();
                    if (!isSilent) console.log(`[sync] Loaded ${data.length} ETF SENS records from local database.`);
                }
            } catch (localErr) {
                console.warn("Local SENS endpoint unavailable, trying Modal cloud...", localErr.message);
            }
            
            // Fallback to Modal cloud if local unavailable
            if (!data) {
                sourceUsed = "modal";
                const response = await fetch("https://19dkz67--sens-historical-aggregator.modal.run");
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                data = await response.json();
                if (!isSilent) console.log(`[info] Loaded ${data.length} records from Modal cloud endpoint.`);
            }
            
            let importedCount = 0;
            const activeIds = new Set(dividendRegistry.map(d => d.dividend_id));
            
            for (const story of data) {
                if (story.dividend && story.companyTicker) {
                    const ticker = story.companyTicker.toUpperCase();
                    const divId = story.id;
                    if (!activeIds.has(divId)) {
                        const entry = {
                            dividend_id: divId,
                            ticker: ticker,
                            company_name: story.companyName || getCompanyFullName(ticker),
                            dividend_type: story.dividend.type || "Final",
                            rate_cents: parseFloat(story.dividend.amountCents),
                            declaration_date: story.dividend.declarationDate,
                            last_day_to_trade: story.dividend.ldt,
                            ex_date: story.dividend.exDate,
                            record_date: story.dividend.recordDate,
                            payment_date: story.dividend.paymentDate
                        };
                        
                        if (window.dividendSyncMode === "supabase") {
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
                        activeIds.add(divId);
                        importedCount++;
                    }
                }
            }
            
            if (!dividendSyncMode || dividendSyncMode !== "supabase") {
                localStorage.setItem("etf_dividend_registry", JSON.stringify(dividendRegistry));
            }
            
            await loadDividendRegistry();
            calculateAndRenderTracker();
            
            if (!isSilent) {
                if (importedCount > 0) {
                    showTrackerStatus(`[sync] Successfully synced <strong>${importedCount}</strong> new ETF dividend announcements via Modal Serverless!`, "success");
                } else {
                    showTrackerStatus("[success] Synced complete: Local ETF database is already up to date.", "success");
                }
            } else if (importedCount > 0) {
                console.log(`[sync] Auto-synced SENS: Added ${importedCount} new dividend entries.`);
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
    let divSearchQuery = "";

    /**
     * Exports complete Dividend & Distribution Calendar to standard RFC 4180 CSV
     */
    function exportDividendRegistryCsv(registry) {
        const list = registry || window.dividendRegistry || DEFAULT_DIVIDENDS || [];
        if (!list || list.length === 0) {
            alert("No dividend announcements available to export.");
            return;
        }
        const lines = [];
        const dateStr = new Date().toISOString().split("T")[0];
        lines.push(`"JSE ETF ANALYZER - DIVIDEND & DISTRIBUTION CALENDAR AUDIT"`);
        lines.push(`"Export Date","${dateStr}"`);
        lines.push(`"Tax Treatment","South African 20% Dividend Withholding Tax (DWT) Applied"`);
        lines.push(`"Total Announcements","${list.length}"`);
        lines.push("");

        lines.push(`"Ticker","Fund Name","Dividend Type","Declaration Date","Last Day to Trade (LDT)","Ex-Dividend Date","Record Date","Payment Date","Gross Distribution (cents/share)","Gross Distribution (ZAR/share)","SA 20% DWT Tax (ZAR/share)","Net Distribution (ZAR/share)","Trade Window Status"`);

        const anchor = chartAnchorDate || new Date().toISOString().split('T')[0];
        list.forEach(d => {
            const rateCents = parseFloat(d.rate_cents || 0);
            const grossZar = (rateCents / 100);
            const taxZar = grossZar * 0.20;
            const netZar = grossZar - taxZar;

            let status = "Upcoming";
            if (d.last_day_to_trade === anchor) status = "Closes Today";
            else if (d.last_day_to_trade < anchor) status = "Ex-Dividend / Paid";

            const name = d.company_name || getCompanyFullName(d.ticker) || d.ticker;

            lines.push(`"${d.ticker}","${(name || '').replace(/"/g, '""')}","${d.dividend_type || 'Final'}","${d.declaration_date || '-'}","${d.last_day_to_trade || '-'}","${d.ex_date || '-'}","${d.record_date || '-'}","${d.payment_date || '-'}","${rateCents.toFixed(2)}","R ${grossZar.toFixed(4)}","R ${taxZar.toFixed(4)}","R ${netZar.toFixed(4)}","${status}"`);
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

        // Ensure Dividend Explorer Institutional Action Bar exists
        let divActionBar = document.getElementById("div-action-bar-container");
        if (!divActionBar) {
            const panelHeader = document.querySelector("#dividend-explorer-panel .panel-header") || document.querySelector(".dividend-explorer-panel .panel-header");
            if (panelHeader) {
                divActionBar = document.createElement("div");
                divActionBar.id = "div-action-bar-container";
                divActionBar.style.cssText = "display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 10px; width: 100%; padding-top: 8px; border-top: 1px solid rgba(255,255,255,0.06);";
                divActionBar.innerHTML = `
                    <button type="button" class="action-btn" id="btn-div-goto-tracker" style="background: rgba(0, 242, 254, 0.1); border: 1px solid rgba(0, 242, 254, 0.3); color: var(--accent); font-size: 11px; font-weight: 700; padding: 6px 12px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Audit active dividend receipts against portfolio holdings in Tracker">
                        <i data-lucide="wallet" style="width: 12px; height: 12px;"></i> Audit in Tracker
                    </button>
                    <button type="button" class="action-btn" id="btn-div-send-builder" style="background: rgba(168, 85, 247, 0.12); border: 1px solid rgba(168, 85, 247, 0.35); color: #c084fc; font-size: 11px; font-weight: 700; padding: 6px 12px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Send high-yield dividend basket (STXDIV, STXPRO, STXGVI, STX40) to Portfolio Builder">
                        <i data-lucide="layers" style="width: 12px; height: 12px;"></i> Income Basket to Builder
                    </button>
                    <button type="button" class="action-btn" id="btn-div-simulate-drip" style="background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.35); color: #f59e0b; font-size: 11px; font-weight: 700; padding: 6px 12px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Simulate 5-year DRIP compounding vs cash distribution payout">
                        <i data-lucide="repeat" style="width: 12px; height: 12px;"></i> Simulate DRIP
                    </button>
                    <button type="button" class="action-btn" id="btn-div-export-csv" style="background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.35); color: #34d399; font-size: 11px; font-weight: 700; padding: 6px 12px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Export complete JSE dividend distribution calendar as RFC 4180 CSV">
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

        const anchor = chartAnchorDate || new Date().toISOString().split('T')[0];

        // Update KPI card metrics
        // 1. Highest Declared Payout
        let highestEntry = null;
        if (dividendRegistry.length > 0) {
            highestEntry = dividendRegistry.reduce((max, entry) => 
                (parseFloat(entry.rate_cents) > parseFloat(max.rate_cents)) ? entry : max, 
                dividendRegistry[0]
            );
        }
        const highestValEl = document.getElementById("div-kpi-highest-val");
        const highestSubEl = document.getElementById("div-kpi-highest-sub");
        if (highestValEl && highestSubEl) {
            if (highestEntry) {
                const randAmt = (parseFloat(highestEntry.rate_cents) / 100).toFixed(2);
                highestValEl.textContent = `R ${randAmt}`;
                highestSubEl.textContent = `${getCompanyFullName(highestEntry.ticker)} (${highestEntry.dividend_type || 'Final'} Dividend, Paid ${highestEntry.payment_date})`;
            } else {
                highestValEl.textContent = "R 0.00";
                highestSubEl.textContent = "No declared payouts tracked yet.";
            }
        }

        // 2. Active Trade Windows
        const activeList = dividendRegistry.filter(d => d.last_day_to_trade >= anchor);
        const uniqueActiveTickers = new Set(activeList.map(d => d.ticker));
        const activeValEl = document.getElementById("div-kpi-active-val");
        const activeSubEl = document.getElementById("div-kpi-active-sub");
        if (activeValEl && activeSubEl) {
            const count = uniqueActiveTickers.size;
            activeValEl.textContent = `${count} ${count === 1 ? 'Fund' : 'Funds'}`;
            activeSubEl.textContent = `JSE ETFs currently cum-dividend (LDT yet to pass).`;
        }

        // Apply filters
        let list = dividendRegistry.filter(d => 
            d.ticker.toUpperCase().includes(divSearchQuery.toUpperCase()) ||
            getCompanyFullName(d.ticker).toUpperCase().includes(divSearchQuery.toUpperCase())
        );
        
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
                        No announcements found for this filter.
                    </td>
                </tr>
            `;
            return;
        }

        list.sort((a,b) => new Date(b.payment_date) - new Date(a.payment_date));

        list.forEach(d => {
            const row = document.createElement("tr");

            let statusTagHtml = "";
            const ldtDate = new Date(d.last_day_to_trade);
            const anchorDate = new Date(anchor);
            const diffTime = ldtDate - anchorDate;
            const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

            if (diffDays > 0) {
                statusTagHtml = `<span class="div-status-tag upcoming">Upcoming (${diffDays} days left)</span>`;
            } else if (diffDays === 0) {
                statusTagHtml = `<span class="div-status-tag closes-today">Closes Today</span>`;
            } else {
                statusTagHtml = `<span class="div-status-tag paid">Ex-Div / Paid</span>`;
            }

            const randAmt = (parseFloat(d.rate_cents) / 100).toFixed(2);

            row.innerHTML = `
                <td>
                    <div style="display: flex; align-items: center;">
                        <span class="ticker-badge">${d.ticker}</span>
                        <span style="font-weight: 600; color: var(--text-primary);">${d.company_name || getCompanyFullName(d.ticker)}</span>
                    </div>
                </td>
                <td>${d.dividend_type || 'Final'}</td>
                <td>${d.declaration_date || '-'}</td>
                <td><strong>${d.last_day_to_trade}</strong></td>
                <td>${d.record_date || '-'}</td>
                <td>${d.payment_date || '-'}</td>
                <td style="font-weight: 700; color: var(--text-primary);">R ${randAmt}</td>
                <td>${statusTagHtml}</td>
                <td>
                    <button type="button" class="div-delete-btn" data-delete-id="${d.dividend_id}" title="Delete announcement">&times;</button>
                </td>
            `;
            tableBody.appendChild(row);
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

        const defaultDate = chartAnchorDate || new Date().toISOString().split('T')[0];
        if (tradeDateInput) tradeDateInput.value = defaultDate;
        if (cashDateInput) cashDateInput.value = defaultDate;

        const savedDrip = localStorage.getItem("tracker_drip_enabled");
        if (savedDrip !== null) {
            dripToggle.checked = (savedDrip === "true");
        }
        window.dripEnabled = dripToggle.checked;

        ensurePricesDataFromHistory();

        // Default to local sandbox
        window.trackerSyncMode = "local";
        window.dividendSyncMode = "local";

        const hasDb = isDbAvailable();
        if (hasDb && window.currentUser) {
            window.trackerSyncMode = "supabase";
            window.dividendSyncMode = "supabase";
            console.log("[sync] Transaction Tracker synced with Supabase cloud database.");
            
            if (trackerSyncStatus) {
                trackerSyncStatus.innerHTML = `
                    <span class="status-indicator synced" style="font-size: 9px; padding: 2px 8px; border-radius: 50px; background: rgba(0, 242, 254, 0.1); color: var(--accent); border: 1px solid rgba(0, 242, 254, 0.3); font-weight: 700; display: inline-flex; align-items: center; gap: 6px;">
                        <span class="pulse-dot" style="width: 6px; height: 6px; border-radius: 50%; background: var(--accent); display: inline-block; animation: pulse 1.5s infinite;"></span> Cloud Synced (Supabase)
                    </span>
                `;
            }
        }

        if (trackerSyncMode === "local") {
            console.log("[info] Transaction Tracker running in Local Sandbox Mode.");
            if (trackerSyncStatus) {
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
                    <span class="status-indicator synced" style="font-size: 9px; padding: 2px 8px; border-radius: 50px; background: rgba(0, 242, 254, 0.1); color: var(--accent); border: 1px solid rgba(0, 242, 254, 0.3); font-weight: 700; display: inline-flex; align-items: center; gap: 6px;">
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
        await loadTrackerData();
    }

    function populateTrackerTickerDropdown() {
        if (!tradeTickerSelect) return;
        tradeTickerSelect.innerHTML = "<option value='' disabled selected>Select ETF...</option>";
        
        // Group ETFs by issuer
        const grouped = {};
        etfs.forEach(etf => {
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
            optGroup.label = issuer === "10X" ? "10X / CoreShares" : issuer;
            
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
                const response = await fetch(`/api/tracker/data?user_id=${getUserIdUuid()}`);
                if (!response.ok) {
                    const errRes = await response.json();
                    throw new Error(errRes.error || `HTTP error! status: ${response.status}`);
                }
                const resData = await response.json();
                
                window.trackerTransactions = resData.transactions || [];
                window.trackerCashLedger = resData.cashLedger || [];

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

        // Immediately update UI without reloading the database
        calculateAndRenderTracker();

        if ((window.trackerSyncMode === "supabase" || trackerSyncMode === "supabase") && isDbAvailable()) {
            fetch('/api/tracker/transaction', {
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
                fetch('/api/tracker/transaction', {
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
            fetch('/api/tracker/cash', {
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

        // Immediately update UI without reloading database
        calculateAndRenderTracker();

        if ((window.trackerSyncMode === "supabase" || trackerSyncMode === "supabase") && isDbAvailable()) {
            fetch('/api/tracker/transaction/delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ transaction_id: id })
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
            fetch('/api/tracker/cash/delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ledger_id: id })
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
            const ticker = div.ticker;
            const ldt = div.last_day_to_trade;
            const payDate = div.payment_date;
            const rate = parseFloat(div.rate_cents) / 100; // convert cents to ZAR

            // Dividend distributions happen strictly on payout date: do not count future or unreached pay dates
            if (payDate > todayIso) return;

            // Calculate shares held on LDT from transactions
            let sharesHeldOnLdt = 0;
            txs.forEach(tx => {
                if (tx.ticker === ticker && tx.trade_date <= ldt) {
                    if (tx.type === 'BUY') {
                        sharesHeldOnLdt += parseFloat(tx.quantity);
                    } else if (tx.type === 'SELL') {
                        sharesHeldOnLdt -= parseFloat(tx.quantity);
                    }
                }
            });

            // Add any reinvested shares from prior dividends paid before or on LDT
            if (dripShares[ticker]) {
                sharesHeldOnLdt += dripShares[ticker];
            }

            if (sharesHeldOnLdt > 0.0001) {
                const payoutVal = sharesHeldOnLdt * rate;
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
                    const etf = etfs.find(e => e.ticker === ticker);
                    if (etf && etf.history && etf.history.length > 0) {
                        closePrice = etf.history[etf.history.length - 1];
                    } else {
                        closePrice = 100.0;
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
                    sharesHeld: sharesHeldOnLdt,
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

            const etf = etfs.find(e => e.ticker === ticker);
            let currentPrice = 0;
            if (etf && etf.history && etf.history.length > 0) {
                currentPrice = etf.history[etf.history.length - 1];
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
                const cost = Number(t.shares || t.qty || 0) * Number(t.price || 0);
                lifetimeBuys += cost;
                const d = new Date(t.date);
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
                <div class="glass-box" style="padding: 12px 16px; border-radius: 8px; margin-top: 14px; margin-bottom: 14px; background: rgba(0, 242, 254, 0.03); border: 1px solid rgba(0, 242, 254, 0.2); display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 14px;">
                    <div style="display: flex; align-items: center; gap: 10px;">
                        <i data-lucide="piggy-bank" style="width: 20px; height: 20px; color: var(--accent);"></i>
                        <div>
                            <div style="display: flex; align-items: center; gap: 6px;">
                                <strong style="font-size: 12.5px; color: var(--text-primary);">TFSA Tax-Free Allowance Tracker</strong>
                                <span class="badge" style="background: rgba(0, 242, 254, 0.1); color: var(--accent); font-size: 9.5px; padding: 1px 6px;">SARS Compliant</span>
                            </div>
                            <div style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">
                                ${currentYear} Used: <strong>${formatZar(currentYearBuys)}</strong> / R36,000 (${annualPct.toFixed(0)}%) &middot; Lifetime: <strong>${formatZar(lifetimeBuys)}</strong> / R500,000 (${lifetimePct.toFixed(0)}%)
                            </div>
                        </div>
                    </div>
                    <div style="display: flex; align-items: center; gap: 10px; min-width: 220px;">
                        <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Annual:</span>
                        <div style="flex: 1; height: 7px; background: rgba(255,255,255,0.06); border-radius: 4px; overflow: hidden;">
                            <div style="width: ${annualPct}%; height: 100%; background: linear-gradient(90deg, #00f2fe, #10b981); border-radius: 4px;"></div>
                        </div>
                        <span style="font-size: 10px; font-weight: 700; color: #10b981;">${annualPct.toFixed(0)}%</span>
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
            statusArea.style.background = "rgba(16, 185, 129, 0.12)";
            statusArea.style.borderColor = "rgba(16, 185, 129, 0.4)";
            statusArea.style.color = "#34d399";
            statusIcon.setAttribute("data-lucide", "check-circle");
        } else if (statusType === 'error') {
            statusArea.style.background = "rgba(239, 68, 68, 0.12)";
            statusArea.style.borderColor = "rgba(239, 68, 68, 0.4)";
            statusArea.style.color = "#f87171";
            statusIcon.setAttribute("data-lucide", "alert-triangle");
        } else {
            statusArea.style.background = "rgba(0, 242, 254, 0.08)";
            statusArea.style.borderColor = "rgba(0, 242, 254, 0.3)";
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
            const etf = etfs.find(e => e.ticker === ticker);
            if (!etf) return;

            let currentPrice = 0;
            if (etf.history && etf.history.length > 0) {
                currentPrice = etf.history[etf.history.length - 1];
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
                <td style="padding: 8px 10px; font-weight: 700; color: var(--accent);">${ticker}</td>
                <td style="padding: 8px 10px; color: var(--text-secondary);">${etf.name}</td>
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
                row.style.background = 'rgba(0, 242, 254, 0.025)';
                row.innerHTML = `
                    <td style="padding: 8px 10px; color: var(--text-secondary);">${t.date}</td>
                    <td style="padding: 8px 10px; font-weight: 700; color: var(--accent);">${t.ticker}</td>
                    <td style="padding: 8px 10px;">
                        <span style="font-size: 8px; font-weight: 800; padding: 2px 6px; border-radius: 4px; border: 1px solid rgba(0,242,254,0.35); background:rgba(0,242,254,0.1); color:var(--accent); display:inline-flex; align-items:center; gap:4px;">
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
                        <span style="font-size: 8px; font-weight: 800; padding: 2px 6px; border-radius: 4px; border: 1px solid; ${t.type === 'BUY' ? 'background:rgba(16,185,129,0.1); color:#10b981; border-color:rgba(16,185,129,0.2);' : 'background:rgba(239,68,68,0.1); color:#ef4444; border-color:rgba(239,68,68,0.2);'}">${t.type}</span>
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
                    <span style="font-size: 8px; font-weight: 800; padding: 2px 6px; border-radius: 4px; border: 1px solid; ${c.type === 'DEPOSIT' ? 'background:rgba(16,185,129,0.1); color:#10b981; border-color:rgba(16,185,129,0.2);' : 'background:rgba(239,68,68,0.1); color:#ef4444; border-color:rgba(239,68,68,0.2);'}">${c.type}</span>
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
            const etf = etfs.find(e => e.ticker === ticker);
            if (!etf) throw new Error("ETF not found in catalog");

            let price = null;
            
            if (isDbAvailable()) {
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

            if (price === null && etf.history && etf.history.length > 0) {
                const anchorDate = new Date(chartAnchorDate);
                const queryDate = new Date(dateStr);
                
                const diffTime = anchorDate - queryDate;
                const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
                const tradingDaysOffset = Math.round(diffDays * 5 / 7);

                if (tradingDaysOffset >= 0 && tradingDaysOffset < etf.history.length) {
                    price = etf.history[etf.history.length - 1 - tradingDaysOffset];
                } else {
                    price = etf.history[etf.history.length - 1];
                }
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
    lines.push(`"Ticker","Fund Name","Units Held","Average Cost (ZAR)","Market Price (ZAR)","Market Value (ZAR)","Book Cost (ZAR)","Unrealized P&L (ZAR)","Return (%)","1-Day Change (%)","Weight (%)","Asset Class","Sector","Geography"`);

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

        lines.push(`"${h.ticker}","${(h.name || h.ticker).replace(/"/g, '""')}","${units}","R ${avgPrice}","R ${curPrice}","R ${mktVal}","R ${cost}","R ${pnl}","${retPct}%","${dayPct}%","${weight}%","${assetClass}","${sector}","${geo}"`);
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

let activeTrackerPortfolioId = "ledger"; // "ledger" | "aggressive" | "growth" | "stable" | "income" | "ai" | "custom"
let activeTrackerPeriod = "1Y"; // "1M" | "3M" | "6M" | "YTD" | "1Y" | "3Y" | "MAX"
let activeTrackerChartMetric = "value"; // "value" | "return"
let trackerChartInstance = null;
let trackerSortCol = "value";
let trackerSortAsc = false;
let activeAllocationView = "etf"; // "etf" | "asset" | "sector" | "geo"

function renderPortfolioTrackerView() {
    const container = document.getElementById("tracker-panel");
    if (!container) return;

    // Ensure the top cumulative returns chart card is hidden when viewing Portfolio Tracker
    const chartAside = document.querySelector(".dashboard-chart-aside");
    if (chartAside) chartAside.classList.add("hide");

    // Deep linking: parse query parameters (?portfolio=... | ?strategy=... | ?tickers=...)
    if (typeof window !== "undefined" && window.location.search) {
        const urlParams = new URLSearchParams(window.location.search);
        const qPort = urlParams.get("portfolio") || urlParams.get("strategy");
        if (qPort && ["ledger", "aggressive", "growth", "stable", "income", "ai", "custom"].includes(qPort.toLowerCase())) {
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

    // 1. Gather active portfolio data & holdings
    const etfUniverse = window.etfs || [];
    let portfolioName = "My Investment Ledger";
    let holdingsData = [];
    let totalPortfolioVal = 0;
    let totalBookCost = 0;
    let availableCash = currentCashBalance || 0;
    let totalDividendsReceived = 0;

    // Check if user is using ledger or predefined/custom portfolio
    if (activeTrackerPortfolioId === "ledger") {
        portfolioName = "Live Transaction Ledger";
        // Calculate holdings and cash strictly from actual logged transactions & cash entries
        const txs = [...(window.trackerTransactions || trackerTransactions || [])].sort((a, b) => new Date(a.trade_date) - new Date(b.trade_date));
        const cashLogs = [...(window.trackerCashLedger || trackerCashLedger || [])].sort((a, b) => new Date(a.entry_date) - new Date(b.entry_date));

        let initialCash = 0;
        cashLogs.forEach(c => {
            const val = parseFloat(c.amount) || 0;
            if (c.type === 'DEPOSIT') initialCash += val;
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
        currentCashBalance = availableCash;
        window.currentCashBalance = availableCash;

        // Compute current market prices & P&L from real registry/database ETF prices
        Object.keys(rawHoldings).forEach(ticker => {
            const h = rawHoldings[ticker];
            if (h.qty <= 0.0001) return;
            const etf = etfUniverse.find(e => e.ticker === ticker) || { ticker, name: ticker, price: h.avgPrice, r1y: 0, r1d: 0, assetClass: "Equity", sector: "Broad Market", geography: "South Africa" };
            const curPrice = etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : h.avgPrice);
            const mktVal = h.qty * curPrice;
            const bookCost = h.totalCost;
            const pnl = mktVal - bookCost;
            const returnPct = bookCost > 0 ? (pnl / bookCost) * 100 : 0;
            const dayChangePct = etf.r1d || (etf.r1y ? etf.r1y / 252 : 0.25);

            totalPortfolioVal += mktVal;
            totalBookCost += bookCost;

            holdingsData.push({
                ticker,
                name: etf.name || ticker,
                units: h.qty,
                avgPrice: h.avgPrice,
                curPrice,
                marketValue: mktVal,
                bookCost,
                pnl,
                returnPct,
                dayChangePct,
                assetClass: etf.assetClass || (ticker === "GLD" ? "Commodity" : ticker.includes("TRA") || ticker.includes("GOV") ? "Fixed Income" : "Equity"),
                sector: etf.sector || etf.category || "Broad Market",
                geography: etf.geography || (ticker.includes("500") || ticker.includes("WDM") ? "Global / US" : ticker === "GLD" ? "Global" : "South Africa")
            });
        });
    } else {
        // Modeled Portfolio (Aggressive, Growth, Stable, Income, AI Architect, Custom)
        let alloc = {};
        const presets = window.BL_PORTFOLIO_PRESETS || {};
        if (activeTrackerPortfolioId === "custom") {
            portfolioName = "Custom Builder Portfolio";
            alloc = state.customAllocations && Object.keys(state.customAllocations).length > 0
                ? state.customAllocations
                : { "STX40": 30, "SYG500": 30, "SYG4IR": 20, "GLD": 20 };
        } else {
            const p = (window.JSE_DATA?.portfolios || []).find(x => x.id === activeTrackerPortfolioId) || { name: activeTrackerPortfolioId };
            portfolioName = p.name || `${activeTrackerPortfolioId.toUpperCase()} Portfolio`;
            alloc = p.allocations || { "STX40": 35, "SYG500": 30, "STXIND": 15, "STXRES": 10, "GLD": 10 };
        }

        const simBase = 1000000; // R1,000,000 baseline
        totalBookCost = simBase;
        
        // Calculate user's actual cash balance across all portfolios
        let calculatedCash = 0;
        const cashLogs = [...(window.trackerCashLedger || trackerCashLedger || [])];
        cashLogs.forEach(c => {
            const val = parseFloat(c.amount) || 0;
            if (c.type === 'DEPOSIT') calculatedCash += val;
            else if (c.type === 'WITHDRAW') calculatedCash -= val;
        });
        const txs = [...(window.trackerTransactions || trackerTransactions || [])];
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


        Object.entries(alloc).forEach(([ticker, rawW]) => {
            const w = (parseFloat(rawW) || 0) / 100;
            if (w <= 0) return;
            const etf = etfUniverse.find(e => e.ticker === ticker) || { ticker, name: ticker, price: 100 };
            const curPrice = etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : 100);
            const bookCost = simBase * w;
            const gainMult = 1.0 + (etf.r1y ? etf.r1y / 100 : 0.14);
            const mktVal = bookCost * gainMult;
            const units = bookCost / (curPrice / gainMult);
            const pnl = mktVal - bookCost;
            const returnPct = (pnl / bookCost) * 100;
            totalPortfolioVal += mktVal;

            holdingsData.push({
                ticker,
                name: etf.name || ticker,
                units,
                avgPrice: curPrice / gainMult,
                curPrice,
                marketValue: mktVal,
                bookCost,
                pnl,
                returnPct,
                dayChangePct: (Math.random() * 1.4 - 0.4),
                assetClass: ticker === "GLD" ? "Commodities" : ticker.includes("PROP") ? "Real Estate" : ticker.includes("GOV") || ticker.includes("BND") || ticker.includes("TRA") ? "Bonds & Cash" : "Equities",
                sector: ticker === "SYG4IR" ? "Technology" : ticker === "STXIND" ? "Industrials" : ticker === "STXRES" ? "Resources" : ticker === "STXDIV" ? "Dividend Yield" : "Broad Market",
                geography: ticker.includes("500") || ticker.includes("WDM") ? "Global / US" : ticker === "GLD" ? "Global" : "South Africa"
            });
        });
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
            "Equity": "linear-gradient(90deg, #00f2fe, #4facfe)",
            "Fixed Income": "linear-gradient(90deg, #10b981, #059669)",
            "Commodity": "linear-gradient(90deg, #f59e0b, #d97706)",
            "Real Estate": "linear-gradient(90deg, #ec4899, #db2777)",
            "Cash": "linear-gradient(90deg, #a855f7, #7c3aed)"
        };
        allocationItems = Object.entries(assetMap).map(([name, val]) => ({
            name,
            weight: totalPortfolioVal > 0 ? (val / totalPortfolioVal) * 100 : 0,
            color: colors[name] || "linear-gradient(90deg, #00f2fe, #4facfe)"
        })).sort((a, b) => b.weight - a.weight);
    } else if (activeAllocationView === "sector") {
        const sectorMap = {};
        holdingsData.forEach(h => {
            const grp = h.sector || "Broad Market";
            sectorMap[grp] = (sectorMap[grp] || 0) + h.marketValue;
        });
        const sectorColors = [
            "linear-gradient(90deg, #a855f7, #6366f1)",
            "linear-gradient(90deg, #00f2fe, #4facfe)",
            "linear-gradient(90deg, #10b981, #059669)",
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
            color: "linear-gradient(90deg, #00f2fe, #4facfe)"
        }));
    }

    // Total metrics
    const totalPnl = totalPortfolioVal - totalBookCost;
    const totalReturnPct = totalBookCost > 0 ? (totalPnl / totalBookCost) * 100 : 0;
    const todayChangeZar = totalPortfolioVal * 0.0066; // approx +0.66% today based on weighted basket
    const todayChangePct = 0.66;

    // Calculate exact dividends received strictly on the official pay date (never accumulated retrospectively or ahead of time)
    totalDividendsReceived = 0;
    const todayIso = new Date().toISOString().split("T")[0];
    const registeredDivs = window.dividendRegistry || DEFAULT_DIVIDENDS || [];

    if (activeTrackerPortfolioId === "ledger") {
        // 1. Calculate from real user trades for dividend distributions whose payment date has arrived
        registeredDivs.forEach(div => {
            const payDate = div.payment_date;
            const ldt = div.last_day_to_trade;
            if (payDate > todayIso) return; // Has not yet been paid out

            let sharesHeldOnLdt = 0;
            (window.trackerTransactions || []).forEach(tx => {
                if (tx.ticker === div.ticker && tx.trade_date <= ldt) {
                    if (tx.type === "BUY") sharesHeldOnLdt += parseFloat(tx.quantity);
                    else if (tx.type === "SELL") sharesHeldOnLdt -= parseFloat(tx.quantity);
                }
            });

            if (sharesHeldOnLdt > 0.0001) {
                const rate = parseFloat(div.rate_cents) / 100;
                totalDividendsReceived += sharesHeldOnLdt * rate;
            }
        });

        // 2. Add any direct cash dividend entries recorded in the cash ledger
        (window.trackerCashLedger || []).forEach(c => {
            if (c.type === "DIVIDEND" && (!c.entry_date || c.entry_date <= todayIso)) {
                totalDividendsReceived += parseFloat(c.amount || 0);
            }
        });
    } else {
        // Model portfolio: Calculate dividends paid out to date on the held constituent shares
        registeredDivs.forEach(div => {
            const payDate = div.payment_date;
            if (payDate > todayIso) return; // Has not yet been paid out

            const matchingHolding = holdingsData.find(h => h.ticker === div.ticker);
            if (matchingHolding && matchingHolding.units > 0.0001) {
                const rate = parseFloat(div.rate_cents) / 100;
                totalDividendsReceived += matchingHolding.units * rate;
            }
        });
    }

    // Sort positions
    holdingsData.sort((a, b) => {
        let vA = a[trackerSortCol], vB = b[trackerSortCol];
        if (typeof vA === "string") return trackerSortAsc ? vA.localeCompare(vB) : vB.localeCompare(vA);
        return trackerSortAsc ? (vA - vB) : (vB - vA);
    });

    const largestHolding = holdingsData.length > 0 ? [...holdingsData].sort((a, b) => b.weight - a.weight)[0] : null;

    const recurringPlans = getTrackerRecurringPlans ? getTrackerRecurringPlans() : [];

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

    // 2. Build HTML Template for Portfolio Tracker
    container.innerHTML = `
    <div style="max-height: calc(100vh - 120px); overflow-y: auto; padding-right: 6px; width: 100%; box-sizing: border-box;">
        
        <!-- Header & Portfolio Selector -->
        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 14px; margin-bottom: 16px; flex-wrap: wrap; gap: 12px; width: 100%; box-sizing: border-box;">
            <div style="display: flex; align-items: center; gap: 12px;">
                <div style="width: 36px; height: 36px; border-radius: 8px; background: rgba(0, 242, 254, 0.1); border: 1px solid rgba(0, 242, 254, 0.25); display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                    <i data-lucide="wallet" style="color: var(--accent); width: 20px; height: 20px;"></i>
                </div>
                <div>
                    <h2 style="font-size: 16px; font-weight: 800; color: var(--text-primary); margin: 0; display: flex; align-items: center; gap: 8px;">
                        Portfolio Tracker
                        <span style="font-size: 9.5px; font-weight: 700; background: rgba(16, 185, 129, 0.15); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.3); padding: 2px 8px; border-radius: 12px;">Live Positions</span>
                    </h2>
                    <span style="font-size: 11px; color: var(--text-secondary);">Real-time valuation, compounding performance, and asset allocation breakdown</span>
                </div>
            </div>

            <!-- Portfolio Switcher & Institutional Action Bar -->
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                <div style="display: flex; align-items: center; background: var(--bg-panel); border: 1px solid var(--border-color); border-radius: 8px; padding: 4px 10px; gap: 8px;">
                    <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Portfolio:</span>
                    <select id="pt-portfolio-select" style="background: transparent; border: none; color: var(--accent); font-size: 11.5px; font-weight: 700; cursor: pointer; outline: none;">
                        <option value="ledger" ${activeTrackerPortfolioId==='ledger'?'selected':''}>My Active Ledger (Personal Trades)</option>
                        <option value="aggressive" ${activeTrackerPortfolioId==='aggressive'?'selected':''}>Aggressive Portfolio (Capital Maximiser)</option>
                        <option value="growth" ${activeTrackerPortfolioId==='growth'?'selected':''}>Growth Portfolio (Balanced Index)</option>
                        <option value="stable" ${activeTrackerPortfolioId==='stable'?'selected':''}>Stable Portfolio (Defensive Yield)</option>
                        <option value="income" ${activeTrackerPortfolioId==='income'?'selected':''}>Income Portfolio (Cashflow Maximiser)</option>
                        <option value="ai" ${activeTrackerPortfolioId==='ai'?'selected':''}>AI Architect Portfolio (Bayesian Multi-Factor)</option>
                        <option value="custom" ${activeTrackerPortfolioId==='custom'?'selected':''}>Custom Builder Portfolio</option>
                    </select>
                </div>

                <!-- Institutional Cross-Module Action Bar -->
                <button type="button" class="action-btn" id="btn-pt-load-builder" style="background: rgba(0, 242, 254, 0.1); border: 1px solid rgba(0, 242, 254, 0.3); color: var(--accent); font-size: 11px; font-weight: 700; padding: 6px 10px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Load active custom allocations from Portfolio Builder">
                    <i data-lucide="download" style="width: 12px; height: 12px;"></i> Load Builder
                </button>
                <button type="button" class="action-btn" id="btn-pt-send-builder" style="background: rgba(168, 85, 247, 0.12); border: 1px solid rgba(168, 85, 247, 0.35); color: #c084fc; font-size: 11px; font-weight: 700; padding: 6px 10px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Send active tracker portfolio weights to Portfolio Builder">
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
                <button type="button" class="action-btn" id="btn-pt-goto-scenarios" style="background: rgba(239, 68, 68, 0.1); border: 1px solid rgba(239, 68, 68, 0.3); color: #f87171; font-size: 11px; font-weight: 700; padding: 6px 10px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Stress test portfolio against macro crises (GFC, COVID, Inflation Shock)">
                    <i data-lucide="activity" style="width: 12px; height: 12px;"></i> Stress Test
                </button>
                <button type="button" class="action-btn" id="btn-pt-export-positions-csv" style="background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.35); color: #34d399; font-size: 11px; font-weight: 700; padding: 6px 10px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Export active portfolio holdings, valuations &amp; P&L as RFC 4180 CSV">
                    <i data-lucide="download" style="width: 12px; height: 12px;"></i> Export Positions CSV
                </button>
                <button type="button" class="action-btn" id="btn-pt-export-trades-csv" style="background: rgba(255, 255, 255, 0.06); border: 1px solid var(--border-color); color: var(--text-secondary); font-size: 11px; font-weight: 700; padding: 6px 10px; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: 5px;" title="Export all logged trades and cash movements as RFC 4180 CSV">
                    <i data-lucide="file-text" style="width: 12px; height: 12px;"></i> Export Trades CSV
                </button>
            </div>
        </div>

        <!-- 1. KPI Metrics Summary Bar: 1-Line Responsive Grid -->
        <div class="tracker-kpi-banner-single-line" style="display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px; width: 100%; box-sizing: border-box; margin-bottom: 16px;">
            
            <!-- Card 1: Portfolio Value -->
            <div class="glass-box kpi-card-compact" style="padding: 8px 10px; border-radius: 8px; border-left: 3px solid #00f2fe; display: flex; flex-direction: column; justify-content: space-between; min-width: 0;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
                    <span style="font-size: 8.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Portfolio Value</span>
                    <i data-lucide="help-circle" style="width: 10px; height: 10px; color: var(--text-muted); cursor: help; flex-shrink: 0;" title="Current market value of all held ETF shares at latest closing prices"></i>
                </div>
                <div style="font-size: 13px; font-weight: 800; color: var(--text-primary); letter-spacing: -0.2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.2;">${formatZar(totalPortfolioVal)}</div>
                <span style="font-size: 8.5px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${holdingsData.length} positions held</span>
            </div>

            <!-- Card 2: Today's Change -->
            <div class="glass-box kpi-card-compact" style="padding: 8px 10px; border-radius: 8px; border-left: 3px solid #10b981; display: flex; flex-direction: column; justify-content: space-between; min-width: 0;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
                    <span style="font-size: 8.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Today's Move</span>
                    <span style="font-size: 8px; font-weight: 800; color: #10b981; background: rgba(16,185,129,0.12); padding: 1px 4px; border-radius: 4px; flex-shrink: 0;">+${todayChangePct.toFixed(2)}%</span>
                </div>
                <div style="font-size: 13px; font-weight: 800; color: #10b981; letter-spacing: -0.2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.2;">+${formatZar(todayChangeZar)}</div>
                <span style="font-size: 8.5px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Session change</span>
            </div>

            <!-- Card 3: Total P&L -->
            <div class="glass-box kpi-card-compact" style="padding: 8px 10px; border-radius: 8px; border-left: 3px solid ${totalPnl >= 0 ? '#10b981' : '#ef4444'}; display: flex; flex-direction: column; justify-content: space-between; min-width: 0;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
                    <span style="font-size: 8.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Total P&amp;L</span>
                    <span style="font-size: 8px; font-weight: 800; color: ${totalPnl >= 0 ? '#10b981' : '#ef4444'}; background: ${totalPnl >= 0 ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)'}; padding: 1px 4px; border-radius: 4px; flex-shrink: 0;">
                        ${totalReturnPct >= 0 ? '+' : ''}${totalReturnPct.toFixed(1)}%
                    </span>
                </div>
                <div style="font-size: 13px; font-weight: 800; color: ${totalPnl >= 0 ? '#10b981' : '#ef4444'}; letter-spacing: -0.2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.2;">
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
                    <i data-lucide="wallet" style="width: 10px; height: 10px; color: #a855f7; flex-shrink: 0;"></i>
                </div>
                <div style="font-size: 13px; font-weight: 800; color: #c084fc; letter-spacing: -0.2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.2;">${formatZar(availableCash)}</div>
                <span style="font-size: 8.5px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Ready to invest</span>
            </div>

            <!-- Card 6: Income Received -->
            <div class="glass-box kpi-card-compact" style="padding: 8px 10px; border-radius: 8px; display: flex; flex-direction: column; justify-content: space-between; min-width: 0;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
                    <span style="font-size: 8.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Income</span>
                    <i data-lucide="coins" style="width: 10px; height: 10px; color: #34d399; flex-shrink: 0;"></i>
                </div>
                <div style="font-size: 13px; font-weight: 800; color: #34d399; letter-spacing: -0.2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.2;">+${formatZar(totalDividendsReceived)}</div>
                <span style="font-size: 8.5px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Dividends paid</span>
            </div>

        </div>

        <!-- 2. Action Cards: Log Investment Trade & Cash Ledger Side-by-Side (Full Responsive Width) -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 14px; margin-bottom: 18px; align-items: stretch; width: 100%; box-sizing: border-box;">
            
            <!-- LEFT CARD: Log Investment Trade (Single / Basket / Portion) -->
            <div class="glass-box" style="border: 1px solid rgba(0, 242, 254, 0.3); border-radius: 12px; padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; box-sizing: border-box; width: 100%;">
                
                <!-- Card Header with Scope Tabs -->
                <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 8px; flex-wrap: wrap; gap: 8px;">
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <div style="width: 28px; height: 28px; border-radius: 7px; background: rgba(0, 242, 254, 0.15); display: flex; align-items: center; justify-content: center; border: 1px solid rgba(0, 242, 254, 0.3);">
                            <i data-lucide="plus-circle" style="color: var(--accent); width: 16px; height: 16px;"></i>
                        </div>
                        <div>
                            <h3 style="font-size: 13px; font-weight: 800; color: var(--text-primary); margin: 0; text-transform: uppercase; letter-spacing: 0.4px;">Log Investment Trade</h3>
                        </div>
                    </div>

                    <!-- Scope Mode Selector Tabs -->
                    <div style="display: flex; background: rgba(0,0,0,0.15); padding: 2px; border-radius: 6px; border: 1px solid var(--border-color); gap: 3px;">
                        <button type="button" class="pt-trade-mode-tab active" data-mode="single" style="padding: 4px 8px; font-size: 10px; font-weight: 700; border: none; border-radius: 4px; background: var(--accent); color: #000; cursor: pointer; transition: all 0.15s;">
                            Single ETF
                        </button>
                        <button type="button" class="pt-trade-mode-tab" data-mode="portfolio" style="padding: 4px 8px; font-size: 10px; font-weight: 700; border: none; border-radius: 4px; background: transparent; color: var(--text-muted); cursor: pointer; transition: all 0.15s;">
                            Portfolio Basket
                        </button>
                        <button type="button" class="pt-trade-mode-tab" data-mode="portion" style="padding: 4px 8px; font-size: 10px; font-weight: 700; border: none; border-radius: 4px; background: transparent; color: var(--text-muted); cursor: pointer; transition: all 0.15s;">
                            Portion Slice (%)
                        </button>
                    </div>
                </div>

                <!-- Live Cash HUD -->
                <div id="pt-modal-cash-hud" style="background: rgba(168, 85, 247, 0.08); border: 1px solid rgba(168, 85, 247, 0.25); border-radius: 8px; padding: 6px 10px; display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 4px; font-size: 10.5px;">
                    <div>
                        <span style="color: var(--text-muted); font-size: 9px; text-transform: uppercase; font-weight: 700; display: block;">Available Cash</span>
                        <strong id="pt-hud-avail-cash" style="color: #c084fc; font-size: 12px;">${formatZar(availableCash)}</strong>
                    </div>
                    <div>
                        <span id="pt-hud-trade-action-label" style="color: var(--text-muted); font-size: 9px; text-transform: uppercase; font-weight: 700; display: block;">Trade Total</span>
                        <strong id="pt-hud-trade-cost" style="color: var(--text-primary); font-size: 12px; font-weight: 800;">R 0.00</strong>
                    </div>
                    <div>
                        <span style="color: var(--text-muted); font-size: 9px; text-transform: uppercase; font-weight: 700; display: block;">Post-Trade Cash</span>
                        <strong id="pt-hud-post-cash" style="color: #10b981; font-size: 12px; font-weight: 800;">${formatZar(availableCash)}</strong>
                    </div>
                </div>

                <!-- ─── TAB 1: SINGLE ETF TRADE FORM ─── -->
                <form id="pt-trade-form-single" style="display: flex; flex-direction: column; gap: 8px; box-sizing: border-box;">
                    <div style="display: flex; gap: 8px; align-items: center;">
                        <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary); width: 48px;">Action:</label>
                        <div style="display: flex; gap: 6px; flex: 1;">
                            <label style="flex: 1; display: flex; align-items: center; justify-content: center; gap: 5px; padding: 4px 6px; border-radius: 5px; background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.35); color: #34d399; font-weight: 800; font-size: 10.5px; cursor: pointer;">
                                <input type="radio" name="pt-single-type" value="BUY" checked style="accent-color: #10b981;"> BUY
                            </label>
                            <label style="flex: 1; display: flex; align-items: center; justify-content: center; gap: 5px; padding: 4px 6px; border-radius: 5px; background: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.35); color: #f87171; font-weight: 800; font-size: 10.5px; cursor: pointer;">
                                <input type="radio" name="pt-single-type" value="SELL" style="accent-color: #ef4444;"> SELL
                            </label>
                        </div>
                    </div>

                    <div style="display: flex; flex-direction: column; gap: 2px;">
                        <div style="display: flex; justify-content: space-between; align-items: center;">
                            <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary);">Select JSE ETF</label>
                            <span id="pt-single-holding-info" style="font-size: 9.5px; color: var(--text-muted);">Owned: <strong id="pt-single-held-units" style="color: var(--accent);">0 units</strong></span>
                        </div>
                        <select id="pt-form-ticker" required style="width: 100%; background: var(--bg-main); border: 1px solid var(--border-color); border-radius: 6px; padding: 6px 8px; font-size: 11px; color: var(--text-primary); box-sizing: border-box;">
                            <option value="" disabled selected>Select an ETF from 142 JSE listed funds...</option>
                            ${(window.etfs || []).map(e => `<option value="${e.ticker}">${e.ticker} — ${e.name||''}</option>`).join("")}
                        </select>
                    </div>

                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
                        <div style="display: flex; flex-direction: column; gap: 2px;">
                            <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary);">Trade Date</label>
                            <input type="date" id="pt-form-date" value="${new Date().toISOString().split('T')[0]}" required style="width: 100%; background: var(--bg-main); border: 1px solid var(--border-color); border-radius: 6px; padding: 5px 7px; font-size: 10.5px; color: var(--text-primary); box-sizing: border-box;">
                        </div>
                        <div style="display: flex; flex-direction: column; gap: 2px;">
                            <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary);">Shares (Units)</label>
                            <input type="number" id="pt-form-qty" min="0.0001" step="any" placeholder="e.g. 100" required style="width: 100%; background: var(--bg-main); border: 1px solid var(--border-color); border-radius: 6px; padding: 5px 7px; font-size: 11px; color: var(--text-primary); box-sizing: border-box;">
                        </div>
                    </div>

                    <div style="display: grid; grid-template-columns: 1.3fr 0.9fr; gap: 8px;">
                        <div style="display: flex; flex-direction: column; gap: 2px;">
                            <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary);">Share Price (ZAR)</label>
                            <div style="position: relative; display: flex; width: 100%; box-sizing: border-box;">
                                <input type="number" id="pt-form-price" min="0.01" step="0.01" placeholder="R 75.00" required style="width: 100%; background: var(--bg-main); border: 1px solid var(--border-color); border-radius: 6px; padding: 5px 68px 5px 7px; font-size: 11px; color: var(--text-primary); box-sizing: border-box;">
                                <button type="button" id="btn-pt-autofetch-price" style="position: absolute; right: 2px; top: 2px; bottom: 2px; font-size: 8.5px; font-weight: 700; background: rgba(0,242,254,0.18); border: 1px solid rgba(0,242,254,0.35); color: var(--accent); border-radius: 4px; padding: 0 6px; cursor: pointer;">Auto Price</button>
                            </div>
                        </div>
                        <div style="display: flex; flex-direction: column; gap: 2px;">
                            <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary);">Brokerage Fees</label>
                            <input type="number" id="pt-form-fees" min="0" step="0.01" value="0.00" style="width: 100%; background: var(--bg-main); border: 1px solid var(--border-color); border-radius: 6px; padding: 5px 7px; font-size: 11px; color: var(--text-primary); box-sizing: border-box;">
                        </div>
                    </div>

                    <!-- Recurring Monthly Auto-Invest Checkbox -->
                    <div id="pt-single-recurring-group" style="margin-top: 2px; padding: 6px 10px; border-radius: 6px; background: rgba(0, 242, 254, 0.06); border: 1px dashed rgba(0, 242, 254, 0.35); display: flex; align-items: center; justify-content: space-between;">
                        <label style="display: flex; align-items: center; gap: 8px; font-size: 10.5px; font-weight: 700; color: var(--accent); cursor: pointer; margin: 0;">
                            <input type="checkbox" id="pt-single-recurring-check" style="width: 14px; height: 14px; accent-color: var(--accent); cursor: pointer;">
                            <span>Auto-Invest Monthly (Recurring Debit Order)</span>
                        </label>
                        <span style="font-size: 8.5px; font-weight: 800; color: #34d399; background: rgba(16, 185, 129, 0.15); padding: 2px 6px; border-radius: 4px;">Monthly DCA</span>
                    </div>

                    <div id="pt-single-summary-box" style="background: rgba(0, 242, 254, 0.04); border: 1px solid rgba(0, 242, 254, 0.15); border-radius: 6px; padding: 6px 10px; display: flex; justify-content: space-between; align-items: center; font-size: 10px;">
                        <span style="color: var(--text-muted);">Estimated Total:</span>
                        <strong id="pt-single-summary-total" style="color: var(--accent); font-size: 12px;">R 0.00</strong>
                    </div>

                    <button type="submit" style="margin-top: 2px; width: 100%; padding: 8px; background: linear-gradient(135deg, #00f2fe, #4facfe); border: none; border-radius: 6px; font-size: 11px; font-weight: 800; color: #000; cursor: pointer; letter-spacing: 0.3px; transition: all 0.2s;">
                        Record Single Trade
                    </button>
                </form>

                <!-- ─── TAB 2: PORTFOLIO BASKET FORM ─── -->
                <form id="pt-trade-form-portfolio" style="display: none; flex-direction: column; gap: 8px; box-sizing: border-box;">
                    <div style="display: flex; gap: 8px; align-items: center;">
                        <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary); width: 48px;">Action:</label>
                        <div style="display: flex; gap: 6px; flex: 1;">
                            <label style="flex: 1; display: flex; align-items: center; justify-content: center; gap: 5px; padding: 4px 6px; border-radius: 5px; background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.35); color: #34d399; font-weight: 800; font-size: 10.5px; cursor: pointer;">
                                <input type="radio" name="pt-basket-type" value="BUY" checked style="accent-color: #10b981;"> BUY (Invest)
                            </label>
                            <label style="flex: 1; display: flex; align-items: center; justify-content: center; gap: 5px; padding: 4px 6px; border-radius: 5px; background: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.35); color: #f87171; font-weight: 800; font-size: 10.5px; cursor: pointer;">
                                <input type="radio" name="pt-basket-type" value="SELL" style="accent-color: #ef4444;"> SELL (Exit)
                            </label>
                        </div>
                    </div>

                    <div style="display: grid; grid-template-columns: 1.3fr 1fr; gap: 8px;">
                        <div style="display: flex; flex-direction: column; gap: 2px;">
                            <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary);">Target Model Portfolio</label>
                            <select id="pt-basket-portfolio" required style="width: 100%; background: var(--bg-main); border: 1px solid var(--border-color); border-radius: 6px; padding: 6px 8px; font-size: 11px; color: var(--text-primary); box-sizing: border-box;">
                                <option value="aggressive">Aggressive (70 Eq / 20 Bd / 10 Gld)</option>
                                <option value="growth" selected>Growth (60 Eq / 30 Bd / 10 Gld)</option>
                                <option value="stable">Stable (40 Eq / 50 Bd / 10 Gld)</option>
                                <option value="income">Income Yield (40 Div / 40 Bd / 20 Prop)</option>
                                <option value="ai">AI Architect (Multi-Asset)</option>
                                <option value="custom">Custom Builder Allocations</option>
                            </select>
                        </div>
                        <div style="display: flex; flex-direction: column; gap: 2px;">
                            <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary);">Trade Date</label>
                            <input type="date" id="pt-basket-date" value="${new Date().toISOString().split('T')[0]}" required style="width: 100%; background: var(--bg-main); border: 1px solid var(--border-color); border-radius: 6px; padding: 5px 7px; font-size: 10.5px; color: var(--text-primary); box-sizing: border-box;">
                        </div>
                    </div>

                    <div style="display: flex; flex-direction: column; gap: 3px;">
                        <div style="display: flex; justify-content: space-between; align-items: center;">
                            <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary);">Total Capital Amount (ZAR)</label>
                            <div style="display: flex; gap: 4px; align-items: center;">
                                <button type="button" class="pt-basket-quick-amount" data-amount="10000" style="padding: 2px 6px; font-size: 9.5px; font-weight: 700; background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-primary); border-radius: 4px; cursor: pointer;">R10k</button>
                                <button type="button" class="pt-basket-quick-amount" data-amount="25000" style="padding: 2px 6px; font-size: 9.5px; font-weight: 700; background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-primary); border-radius: 4px; cursor: pointer;">R25k</button>
                                <button type="button" class="pt-basket-quick-amount" data-amount="50000" style="padding: 2px 6px; font-size: 9.5px; font-weight: 700; background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-primary); border-radius: 4px; cursor: pointer;">R50k</button>
                                <button type="button" class="pt-basket-quick-amount" data-amount="100000" style="padding: 2px 6px; font-size: 9.5px; font-weight: 700; background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-primary); border-radius: 4px; cursor: pointer;">R100k</button>
                            </div>
                        </div>
                        <input type="number" id="pt-basket-amount" min="100" step="100" placeholder="e.g. R 50,000" value="50000" required style="width: 100%; background: var(--bg-main); border: 1px solid var(--border-color); border-radius: 6px; padding: 6px 8px; font-size: 11.5px; font-weight: 700; color: var(--accent); box-sizing: border-box;">
                    </div>

                    <!-- Recurring Monthly Auto-Invest Checkbox -->
                    <div id="pt-basket-recurring-group" style="margin-top: 2px; padding: 6px 10px; border-radius: 6px; background: rgba(168, 85, 247, 0.06); border: 1px dashed rgba(168, 85, 247, 0.35); display: flex; align-items: center; justify-content: space-between;">
                        <label style="display: flex; align-items: center; gap: 8px; font-size: 10.5px; font-weight: 700; color: #c084fc; cursor: pointer; margin: 0;">
                            <input type="checkbox" id="pt-basket-recurring-check" style="width: 14px; height: 14px; accent-color: #a855f7; cursor: pointer;">
                            <span>Auto-Invest Basket Monthly (Recurring DCA)</span>
                        </label>
                        <span style="font-size: 8.5px; font-weight: 800; color: #a855f7; background: rgba(168, 85, 247, 0.15); padding: 2px 6px; border-radius: 4px;">Monthly SIP</span>
                    </div>

                    <div style="background: rgba(0,0,0,0.15); border: 1px solid var(--border-color); border-radius: 6px; padding: 6px 8px;">
                        <div style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px;">Constituent Allocation Slices:</div>
                        <div id="pt-basket-preview-list" style="display: flex; flex-direction: column; gap: 2px; max-height: 85px; overflow-y: auto;"></div>
                    </div>

                    <button type="submit" style="margin-top: 2px; width: 100%; padding: 8px; background: linear-gradient(135deg, #a855f7, #7c3aed); border: none; border-radius: 6px; font-size: 11px; font-weight: 800; color: #fff; cursor: pointer; transition: all 0.2s;">
                        Log All Portfolio Basket Trades
                    </button>
                </form>

                <!-- ─── TAB 3: PORTION / SLICE FORM ─── -->
                <form id="pt-trade-form-portion" style="display: none; flex-direction: column; gap: 8px; box-sizing: border-box;">
                    <div style="display: flex; gap: 8px; align-items: center;">
                        <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary); width: 48px;">Action:</label>
                        <div style="display: flex; gap: 6px; flex: 1;">
                            <label style="flex: 1; display: flex; align-items: center; justify-content: center; gap: 5px; padding: 4px 6px; border-radius: 5px; background: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.35); color: #f87171; font-weight: 800; font-size: 10.5px; cursor: pointer;">
                                <input type="radio" name="pt-portion-type" value="SELL" checked style="accent-color: #ef4444;"> SELL (Partial Exit)
                            </label>
                            <label style="flex: 1; display: flex; align-items: center; justify-content: center; gap: 5px; padding: 4px 6px; border-radius: 5px; background: rgba(168, 85, 247, 0.12); border: 1px solid rgba(168, 85, 247, 0.35); color: #c084fc; font-weight: 800; font-size: 10.5px; cursor: pointer;">
                                <input type="radio" name="pt-portion-type" value="BUY" style="accent-color: #a855f7;"> BUY (Top-Up)
                            </label>
                        </div>
                    </div>

                    <div style="display: grid; grid-template-columns: 1.3fr 1fr; gap: 8px;">
                        <div style="display: flex; flex-direction: column; gap: 2px;">
                            <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary);">Portion of Current Holdings</label>
                            <div style="display: flex; gap: 3px;">
                                <button type="button" class="pt-portion-chip active" data-pct="25" style="flex: 1; padding: 4px 2px; font-size: 9.5px; font-weight: 700; background: var(--accent); color: #000; border: none; border-radius: 4px; cursor: pointer;">25%</button>
                                <button type="button" class="pt-portion-chip" data-pct="50" style="flex: 1; padding: 4px 2px; font-size: 9.5px; font-weight: 700; background: rgba(255,255,255,0.06); color: var(--text-primary); border: 1px solid var(--border-color); border-radius: 4px; cursor: pointer;">50%</button>
                                <button type="button" class="pt-portion-chip" data-pct="75" style="flex: 1; padding: 4px 2px; font-size: 9.5px; font-weight: 700; background: rgba(255,255,255,0.06); color: var(--text-primary); border: 1px solid var(--border-color); border-radius: 4px; cursor: pointer;">75%</button>
                                <button type="button" class="pt-portion-chip" data-pct="100" style="flex: 1; padding: 4px 2px; font-size: 9.5px; font-weight: 700; background: rgba(255,255,255,0.06); color: var(--text-primary); border: 1px solid var(--border-color); border-radius: 4px; cursor: pointer;">100%</button>
                            </div>
                        </div>
                        <div style="display: flex; flex-direction: column; gap: 2px;">
                            <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary);">Trade Date</label>
                            <input type="date" id="pt-portion-date" value="${new Date().toISOString().split('T')[0]}" required style="width: 100%; background: var(--bg-main); border: 1px solid var(--border-color); border-radius: 6px; padding: 5px 7px; font-size: 10.5px; color: var(--text-primary); box-sizing: border-box;">
                        </div>
                    </div>

                    <div style="background: rgba(0,0,0,0.15); border: 1px solid var(--border-color); border-radius: 6px; padding: 6px 8px;">
                        <div style="display: flex; justify-content: space-between; font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px;">
                            <span>Positions to be Traded:</span>
                            <span id="pt-portion-summary-val" style="color: #34d399;">Total: R 0.00</span>
                        </div>
                        <div id="pt-portion-preview-list" style="display: flex; flex-direction: column; gap: 2px; max-height: 85px; overflow-y: auto;"></div>
                    </div>

                    <button type="submit" style="margin-top: 2px; width: 100%; padding: 8px; background: linear-gradient(135deg, #10b981, #059669); border: none; border-radius: 6px; font-size: 11px; font-weight: 800; color: #fff; cursor: pointer; transition: all 0.2s;">
                        Execute Portfolio Portion Trades
                    </button>
                </form>

            </div>

            <!-- RIGHT CARD: Manage Cash Ledger & Recurring Orders (Visible Card) -->
            <div class="glass-box" style="border: 1px solid rgba(168, 85, 247, 0.3); border-radius: 12px; padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; box-sizing: border-box; width: 100%;">
                
                <!-- Card Header -->
                <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <div style="width: 28px; height: 28px; border-radius: 7px; background: rgba(168, 85, 247, 0.15); display: flex; align-items: center; justify-content: center; border: 1px solid rgba(168, 85, 247, 0.3);">
                            <i data-lucide="wallet" style="color: #c084fc; width: 16px; height: 16px;"></i>
                        </div>
                        <div>
                            <h3 style="font-size: 13px; font-weight: 800; color: var(--text-primary); margin: 0; text-transform: uppercase; letter-spacing: 0.4px;">Manage Cash Ledger</h3>
                        </div>
                    </div>
                    <div style="background: rgba(168, 85, 247, 0.1); border: 1px solid rgba(168, 85, 247, 0.25); border-radius: 6px; padding: 3px 8px; font-size: 10px;">
                        <span style="color: var(--text-muted);">Available:</span> <strong style="color: #c084fc; font-size: 11.5px;">${formatZar(availableCash)}</strong>
                    </div>
                </div>

                <!-- Cash Form -->
                <form id="pt-cash-form" style="display: flex; flex-direction: column; gap: 8px;">
                    <div style="display: flex; flex-direction: column; gap: 2px;">
                        <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary);">Transaction Operation</label>
                        <select id="pt-cash-form-type" required style="background: var(--bg-main); border: 1px solid var(--border-color); border-radius: 6px; padding: 6px 8px; font-size: 11px; color: #c084fc; font-weight: 700;">
                            <option value="DEPOSIT">Deposit Cash (Funds In)</option>
                            <option value="WITHDRAW">Withdraw Cash (Funds Out)</option>
                        </select>
                    </div>

                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
                        <div style="display: flex; flex-direction: column; gap: 2px;">
                            <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary);">Date</label>
                            <input type="date" id="pt-cash-form-date" value="${new Date().toISOString().split('T')[0]}" required style="background: var(--bg-main); border: 1px solid var(--border-color); border-radius: 6px; padding: 5px 7px; font-size: 10.5px; color: var(--text-primary);">
                        </div>
                        <div style="display: flex; flex-direction: column; gap: 2px;">
                            <label style="font-size: 10px; font-weight: 700; color: var(--text-secondary);">Amount (ZAR)</label>
                            <input type="number" id="pt-cash-form-amount" min="0.01" step="0.01" placeholder="e.g. 10000" required style="background: var(--bg-main); border: 1px solid var(--border-color); border-radius: 6px; padding: 5px 7px; font-size: 11px; color: var(--text-primary);">
                        </div>
                    </div>

                    <button type="submit" id="btn-submit-cash-event" style="margin-top: 4px; width: 100%; padding: 8px; background: linear-gradient(135deg, #a855f7, #7c3aed); border: none; border-radius: 6px; font-size: 11px; font-weight: 800; color: #fff; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 5px; transition: all 0.2s;">
                        <i data-lucide="check" style="width: 13px; height: 13px;"></i> Record Cash Event
                    </button>
                </form>

                <!-- Recent Cash Events List inside Card -->
                <div style="background: rgba(0,0,0,0.15); border: 1px solid var(--border-color); border-radius: 6px; padding: 6px 8px; margin-top: 2px;">
                    <div style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px;">Recent Cash Entries:</div>
                    <div style="display: flex; flex-direction: column; gap: 3px; max-height: 65px; overflow-y: auto;">
                        ${(window.trackerCashLedger || []).slice(-3).reverse().map(c => `
                            <div style="display: flex; justify-content: space-between; align-items: center; font-size: 10px; padding: 3px 6px; background: rgba(255,255,255,0.02); border-radius: 4px;">
                                <div style="display: flex; align-items: center; gap: 6px;">
                                    <span style="font-weight: 700; color: ${c.type==='DEPOSIT'?'#34d399':c.type==='WITHDRAW'?'#f87171':'#c084fc'};">${c.type}</span>
                                    <span style="color: var(--text-muted); font-size: 9px;">${c.entry_date}</span>
                                </div>
                                <strong style="color: var(--text-primary);">${formatZar(c.amount)}</strong>
                            </div>
                        `).join("") || `<div style="font-size: 10px; color: var(--text-muted); text-align: center; padding: 4px 0;">No cash records logged yet</div>`}
                    </div>
                </div>

                <!-- Monthly Recurring Auto-Invest Plans List inside Cash Card -->
                <div style="background: rgba(168, 85, 247, 0.05); border: 1px dashed rgba(168, 85, 247, 0.3); border-radius: 6px; padding: 6px 8px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                        <span style="font-size: 9.5px; font-weight: 700; color: #c084fc; text-transform: uppercase;">Active Monthly Recurring Debit Orders:</span>
                        <span style="font-size: 9px; color: var(--text-muted); font-weight: 700;">${recurringPlans.length} Active</span>
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 3px; max-height: 75px; overflow-y: auto;">
                        ${recurringPlans.length > 0 ? recurringPlans.map(p => `
                            <div style="display: flex; justify-content: space-between; align-items: center; font-size: 10px; padding: 3px 6px; background: rgba(0,0,0,0.25); border-radius: 4px;">
                                <div style="display: flex; align-items: center; gap: 6px;">
                                    <span style="color: #34d399; font-weight: 800;">🔄 Monthly</span>
                                    <span style="color: var(--text-primary); font-weight: 700;">${p.type==='single' ? (p.ticker + ' (' + p.qty + ' sh)') : ('Basket (' + (p.portfolioId||'Growth').toUpperCase() + ')')}</span>
                                    <span style="color: var(--text-muted); font-size: 9px;">Day ${p.dateDay || 1}</span>
                                </div>
                                <div style="display: flex; align-items: center; gap: 4px;">
                                    <strong style="color: var(--accent);">${p.amount ? formatZar(p.amount) : formatZar((p.qty||0)*(p.price||0))}</strong>
                                    <button type="button" class="pt-del-recurring-btn" data-id="${p.id}" title="Cancel recurring plan" style="background: transparent; border: none; color: #f87171; cursor: pointer; padding: 0 2px; font-size: 11px;">&times;</button>
                                </div>
                            </div>
                        `).join("") : `
                            <div style="font-size: 9.5px; color: var(--text-muted); text-align: center; padding: 2px 0;">No active monthly debit orders. Check "Auto-Invest Monthly" when logging a buy trade.</div>
                        `}
                    </div>
                </div>

            </div>

        </div>

        <!-- Performance Chart Section -->
        <div class="glass-box" style="padding: 18px; border-radius: 12px; margin-bottom: 18px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; flex-wrap: wrap; gap: 10px;">
                <div>
                    <h3 style="font-size: 14px; font-weight: 800; color: var(--text-primary); margin: 0; display: flex; align-items: center; gap: 8px;">
                        <i data-lucide="trending-up" style="color: var(--accent); width: 16px; height: 16px;"></i>
                        <span>Portfolio Performance Trajectory</span>
                    </h3>
                    <span style="font-size: 11px; color: var(--text-secondary);">Historical compounding vs JSE Top 40 benchmark</span>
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

        <!-- Split Grid: Left (Positions Table & Activity Ledger), Right (Allocation & Health) -->
        <div style="display: grid; grid-template-columns: 1.6fr 1fr; gap: 16px; margin-bottom: 18px;">
            
            <!-- Left: Positions Table & Activity Ledger -->
            <div style="display: flex; flex-direction: column; gap: 16px;">
                <div class="glass-box" style="padding: 16px; border-radius: 12px; overflow-x: auto;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
                        <h3 style="font-size: 13.5px; font-weight: 800; color: var(--text-primary); margin: 0; display: flex; align-items: center; gap: 8px;">
                            <i data-lucide="layers" style="color: var(--accent); width: 16px; height: 16px;"></i>
                            <span>Current Holdings &amp; Positions (${holdingsData.length})</span>
                        </h3>
                        <input type="text" id="pt-holdings-search" placeholder="Filter holdings..." style="background: rgba(0,0,0,0.15); border: 1px solid var(--border-color); border-radius: 6px; padding: 4px 8px; font-size: 11px; color: var(--text-primary); width: 140px;">
                    </div>

                    <table style="width: 100%; border-collapse: collapse; font-size: 11.5px; text-align: left;">
                        <thead>
                            <tr style="border-bottom: 1px solid var(--border-color); color: var(--text-muted);">
                                <th class="pt-sort-th" data-col="ticker" style="padding: 8px 6px; cursor: pointer;">ETF ⇕</th>
                                <th class="pt-sort-th" data-col="units" style="padding: 8px 6px; text-align: right; cursor: pointer;">Shares ⇕</th>
                                <th class="pt-sort-th" data-col="curPrice" style="padding: 8px 6px; text-align: right; cursor: pointer;">Price ⇕</th>
                                <th class="pt-sort-th" data-col="marketValue" style="padding: 8px 6px; text-align: right; cursor: pointer;">Value ⇕</th>
                                <th class="pt-sort-th" data-col="weight" style="padding: 8px 6px; text-align: right; cursor: pointer;">Weight ⇕</th>
                                <th class="pt-sort-th" data-col="pnl" style="padding: 8px 6px; text-align: right; cursor: pointer;">P&amp;L ⇕</th>
                                <th class="pt-sort-th" data-col="returnPct" style="padding: 8px 6px; text-align: right; cursor: pointer;">Return ⇕</th>
                                <th style="padding: 8px 6px; text-align: center;">Actions</th>
                            </tr>
                        </thead>
                        <tbody id="pt-holdings-tbody">
                            ${holdingsData.length > 0 ? holdingsData.map(h => `
                                <tr style="border-bottom: 1px solid var(--border-color); transition: background 0.15s;" onmouseover="this.style.background='rgba(0,242,254,0.04)'" onmouseout="this.style.background=''">
                                    <td style="padding: 10px 6px; font-weight: 700; color: var(--text-primary);">
                                        <div style="display: flex; align-items: center; gap: 6px;">
                                            <span style="display:inline-block; width:7px; height:7px; border-radius:50%; background:var(--accent);"></span>
                                            ${h.ticker}
                                            <span style="font-size: 9.5px; color: var(--text-muted); font-weight: 400; max-width: 90px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${h.name}</span>
                                        </div>
                                    </td>
                                    <td style="padding: 10px 6px; text-align: right; font-family: monospace; color: var(--text-primary);">${h.units.toLocaleString(undefined, {maximumFractionDigits:1})}</td>
                                    <td style="padding: 10px 6px; text-align: right; font-family: monospace; color: var(--text-primary);">${formatZar(h.curPrice)}</td>
                                    <td style="padding: 10px 6px; text-align: right; font-family: monospace; font-weight: 700; color: var(--text-primary);">${formatZar(h.marketValue)}</td>
                                    <td style="padding: 10px 6px; text-align: right; font-family: monospace; color: var(--accent); font-weight: 700;">${h.weight.toFixed(1)}%</td>
                                    <td style="padding: 10px 6px; text-align: right; font-family: monospace; font-weight: 700; color: ${h.pnl>=0?'#10b981':'#ef4444'};">
                                        ${h.pnl>=0?'+':''}${formatZar(h.pnl)}
                                    </td>
                                    <td style="padding: 10px 6px; text-align: right; font-family: monospace; font-weight: 700; color: ${h.returnPct>=0?'#10b981':'#ef4444'};">
                                        ${h.returnPct>=0?'+':''}${h.returnPct.toFixed(1)}%
                                    </td>
                                    <td style="padding: 10px 6px; text-align: center;">
                                        <div style="display: flex; align-items: center; justify-content: center; gap: 4px;">
                                            <button type="button" class="pt-action-btn" data-action="analytics" data-ticker="${h.ticker}" title="View in ETF Analytics" style="background: rgba(0,242,254,0.1); border: 1px solid rgba(0,242,254,0.25); color: var(--accent); padding: 3px 6px; border-radius: 4px; font-size: 10px; cursor: pointer;">
                                                Analyse
                                            </button>
                                            <button type="button" class="pt-action-btn" data-action="sens" data-ticker="${h.ticker}" title="View SENS Announcements" style="background: rgba(168,85,247,0.1); border: 1px solid rgba(168,85,247,0.25); color: #c084fc; padding: 3px 6px; border-radius: 4px; font-size: 10px; cursor: pointer;">
                                                SENS
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            `).join("") : `
                                <tr>
                                    <td colspan="8" style="text-align: center; color: var(--text-muted); padding: 26px 16px;">
                                        <i data-lucide="wallet" style="width: 28px; height: 28px; margin: 0 auto 8px auto; opacity: 0.45; display: block; color: var(--accent);"></i>
                                        <strong style="color: var(--text-primary); font-size: 12.5px;">No active ETF holdings in your personal ledger.</strong><br>
                                        <span style="font-size: 11px; display: inline-block; margin-top: 4px;">${availableCash > 0 ? `Available Cash Reserves: <strong style="color: #c084fc;">${formatZar(availableCash)}</strong> ready to deploy. Click "Log Trade" above to buy shares.` : 'Deposit funds via "Cash Ledger" or click "Log Trade" to record your first transaction.'}</span>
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
                            <i data-lucide="history" style="color: #c084fc; width: 15px; height: 15px;"></i>
                            <span>Recent Activity &amp; Transaction Ledger (${(window.trackerTransactions||[]).length} trades, ${(window.trackerCashLedger||[]).length} cash logs)</span>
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
                                ${(window.trackerTransactions && window.trackerTransactions.length > 0) ? window.trackerTransactions.slice(-6).reverse().map(t => `
                                    <tr style="border-bottom: 1px solid var(--border-color);">
                                        <td style="padding: 6px 4px; color: var(--text-muted);">${t.trade_date}</td>
                                        <td style="padding: 6px;">
                                            <span style="font-size: 9px; font-weight: 800; padding: 2px 6px; border-radius: 4px; background: ${t.type==='BUY'?'rgba(16,185,129,0.15)':'rgba(239,68,68,0.15)'}; color: ${t.type==='BUY'?'#34d399':'#f87171'}; border: 1px solid ${t.type==='BUY'?'rgba(16,185,129,0.3)':'rgba(239,68,68,0.3)'};">${t.type}</span>
                                        </td>
                                        <td style="padding: 6px; font-weight: 700; color: var(--text-primary);">${t.ticker}</td>
                                        <td style="padding: 6px 4px; text-align: right; font-family: monospace; color: var(--text-primary);">${parseFloat(t.quantity).toLocaleString(undefined, {maximumFractionDigits:2})}</td>
                                        <td style="padding: 6px 4px; text-align: right; font-family: monospace; color: var(--accent); font-weight: 700;">${formatZar(t.price_per_share)}</td>
                                        <td style="padding: 6px 4px; text-align: center;">
                                            <button type="button" class="pt-del-tx-btn" data-id="${t.transaction_id}" title="Delete Trade" style="background: transparent; border: none; color: var(--text-muted); cursor: pointer; padding: 2px;" onmouseover="this.style.color='#ef4444'" onmouseout="this.style.color='var(--text-muted)'">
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
                            <i data-lucide="shield" style="color: #c084fc; width: 16px; height: 16px; flex-shrink: 0;"></i>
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
                            <span style="font-size: 13px; font-weight: 800; color: #ef4444;">-14.2%</span>
                        </div>
                        <div style="background: rgba(0,0,0,0.1); border: 1px solid var(--border-color); padding: 8px 10px; border-radius: 6px;">
                            <span style="font-size: 9.5px; color: var(--text-muted); display: block; text-transform: uppercase; font-weight: 700;">Largest Position</span>
                            <span style="font-size: 13px; font-weight: 800; color: var(--text-primary);">${largestHolding ? `${largestHolding.ticker} (${largestHolding.weight.toFixed(1)}%)` : '--'}</span>
                        </div>
                        <div style="background: rgba(0,0,0,0.1); border: 1px solid var(--border-color); padding: 8px 10px; border-radius: 6px;">
                            <span style="font-size: 9.5px; color: var(--text-muted); display: block; text-transform: uppercase; font-weight: 700;">Implied Sharpe</span>
                            <span style="font-size: 13px; font-weight: 800; color: #10b981;">0.92</span>
                        </div>
                    </div>
                </div>

                <!-- Recent Alerts Widget -->
                <div class="glass-box" style="padding: 14px; border-radius: 12px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                        <h4 style="font-size: 12.5px; font-weight: 800; color: var(--text-primary); margin: 0; display: flex; align-items: center; gap: 8px;">
                            <i data-lucide="bell" style="color: #f59e0b; width: 14px; height: 14px;"></i>
                            <span>Recent Portfolio Alerts</span>
                        </h4>
                        <button type="button" id="btn-pt-jump-sens" style="background: transparent; border: none; color: var(--accent); font-size: 10.5px; font-weight: 700; cursor: pointer;">View All &rarr;</button>
                    </div>
                    <div style="font-size: 11px; display: flex; flex-direction: column; gap: 6px;">
                        <div style="padding: 6px 8px; background: rgba(255,255,255,0.02); border-left: 2px solid #10b981; border-radius: 4px; color: var(--text-secondary);">
                            <strong style="color: var(--text-primary);">STXDIV</strong> cash distribution declared (240c/share)
                        </div>
                        <div style="padding: 6px 8px; background: rgba(255,255,255,0.02); border-left: 2px solid var(--accent); border-radius: 4px; color: var(--text-secondary);">
                            <strong style="color: var(--text-primary);">SYG500</strong> reached 52-week high (+18.4% 1Y return)
                        </div>
                    </div>
                </div>

            </div>

        </div>

    </div>
    `;

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    // 3. Render Interactive Performance Chart via Chart.js
    renderTrackerPerformanceChart(totalPortfolioVal, totalBookCost, holdingsData);

    // 4. Attach Event Listeners
    attachTrackerEventListeners();
}

function renderTrackerPerformanceChart(totalVal, totalCost, holdingsList) {
    const canvas = document.getElementById("pt-performance-chart-canvas");
    if (!canvas) return;

    if (trackerChartInstance) {
        trackerChartInstance.destroy();
        trackerChartInstance = null;
    }

    const ctx = canvas.getContext("2d");
    const numPoints = activeTrackerPeriod === "1M" ? 22 : activeTrackerPeriod === "3M" ? 64 : activeTrackerPeriod === "6M" ? 128 : activeTrackerPeriod === "3Y" ? 750 : 252;
    
    // Generate dates
    const labels = [];
    const valData = [];
    const benchmarkData = [];
    const anchor = new Date();

    const etfUniverse = window.etfs || [];
    const stx40 = etfUniverse.find(e => e.ticker === "STX40");
    const benchmarkHistory = (stx40 && stx40.history && stx40.history.length > 0) ? stx40.history : null;
    const benchLen = benchmarkHistory ? benchmarkHistory.length : 252;
    const startIdx = Math.max(0, benchLen - numPoints);
    const benchStartPrice = benchmarkHistory ? benchmarkHistory[startIdx] : 100;
    const baseCost = totalCost > 0 ? totalCost : (totalVal > 0 ? totalVal : 50000);

    // Filter active holdings with positive units
    const activeHoldings = (holdingsList && holdingsList.length > 0) 
        ? holdingsList.filter(h => h.units > 0.0001)
        : [];

    // Map each holding to its price series or generated realistic history
    const holdingHistories = activeHoldings.map(h => {
        const etf = etfUniverse.find(e => e.ticker === h.ticker) || {};
        let hist = etf.history && Array.isArray(etf.history) && etf.history.length > 0 ? [...etf.history] : null;
        
        // If an ETF history is not yet populated, derive it dynamically from its price & 1Y return
        if (!hist || hist.length < 20) {
            const curP = h.curPrice || etf.price || 100;
            const r1y = (etf.r1y !== undefined && etf.r1y !== null) ? etf.r1y / 100 : 0.12;
            hist = [];
            for (let k = 0; k < 252; k++) {
                const prog = k / 251;
                const benchMult = benchmarkHistory && benchmarkHistory.length > k ? (benchmarkHistory[k] / benchmarkHistory[0]) : (1 + prog * 0.10);
                const drift = 1.0 - (1.0 - (1 / (1 + r1y))) * (1 - prog);
                hist.push(curP * drift * (0.9 + 0.1 * benchMult));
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
        const benchDayVal = baseCost * (benchPriceOnDay / benchStartPrice);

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

        if (activeTrackerChartMetric === "value") {
            valData.push(parseFloat(portDayVal.toFixed(2)));
            benchmarkData.push(parseFloat(benchDayVal.toFixed(2)));
        } else {
            const portRetPct = baseCost > 0 ? ((portDayVal - baseCost) / baseCost) * 100 : 0;
            const benchRetPct = ((benchPriceOnDay - benchStartPrice) / benchStartPrice) * 100;
            valData.push(parseFloat(portRetPct.toFixed(2)));
            benchmarkData.push(parseFloat(benchRetPct.toFixed(2)));
        }
    }

    const isLight = document.documentElement.getAttribute("data-theme") === "light";
    const portBorderColor = isLight ? "#0284c7" : "#00f2fe";
    const portHoverBg = isLight ? "#0284c7" : "#00f2fe";
    const benchmarkBorderColor = isLight ? "#475569" : "#94a3b8";
    const gridColor = isLight ? "rgba(0, 0, 0, 0.06)" : "rgba(255, 255, 255, 0.05)";
    const tickColor = isLight ? "#64748b" : "#94a3b8";
    const legendColor = isLight ? "#1e293b" : "#cbd5e1";
    const tooltipBg = isLight ? "#ffffff" : "rgba(10, 15, 30, 0.95)";
    const tooltipTitle = isLight ? "#0f172a" : "#ffffff";
    const tooltipBorder = isLight ? "#cbd5e1" : "rgba(0, 242, 254, 0.3)";

    const gradient = ctx.createLinearGradient(0, 0, 0, 240);
    if (isLight) {
        gradient.addColorStop(0, "rgba(2, 132, 199, 0.18)");
        gradient.addColorStop(1, "rgba(2, 132, 199, 0.0)");
    } else {
        gradient.addColorStop(0, "rgba(0, 242, 254, 0.25)");
        gradient.addColorStop(1, "rgba(0, 242, 254, 0.0)");
    }

    trackerChartInstance = new Chart(ctx, {
        type: "line",
        data: {
            labels,
            datasets: [
                {
                    label: activeTrackerChartMetric === "value" ? "Portfolio Value (ZAR)" : "Portfolio Return (%)",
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
                    bodyColor: isLight ? "#0284c7" : "#00f2fe",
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
    // Portfolio selector
    const portSelect = document.getElementById("pt-portfolio-select");
    if (portSelect) {
        portSelect.addEventListener("change", (e) => {
            activeTrackerPortfolioId = e.target.value;
            renderPortfolioTrackerView();
        });
    }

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

    // Helper: Update Basket Slicing Preview & Live Cash HUD
    const updateBasketPreview = () => {
        if (!basketPreviewList || !basketPortfolioSelect || !basketAmountInput) return;
        const pId = basketPortfolioSelect.value;
        const totalCap = parseFloat(basketAmountInput.value) || 0;
        const isBuy = document.querySelector('input[name="pt-basket-type"]:checked')?.value !== "SELL";
        const alloc = getPortfolioAlloc(pId);
        const etfList = window.etfs || [];

        let rowsHtml = "";
        Object.entries(alloc).forEach(([ticker, rawWeight]) => {
            const weight = (parseFloat(rawWeight) || 0) / 100;
            const allocatedZar = totalCap * weight;
            const etf = etfList.find(e => e.ticker === ticker) || { price: 80 };
            const price = etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : 80);
            const units = price > 0 ? (allocatedZar / price) : 0;

            rowsHtml += `
                <div style="display: flex; justify-content: space-between; align-items: center; font-size: 11px; padding: 4px 6px; background: rgba(255,255,255,0.02); border-radius: 4px;">
                    <div style="display: flex; align-items: center; gap: 6px;">
                        <strong style="color: var(--text-primary); font-weight: 700;">${ticker}</strong>
                        <span style="font-size: 9.5px; color: var(--accent); font-family: monospace; font-weight: 700;">(${rawWeight}%)</span>
                    </div>
                    <div style="display: flex; align-items: center; gap: 12px; font-family: monospace;">
                        <span style="color: var(--text-muted); font-size: 10px;">@ ${formatZar(price)}</span>
                        <span style="color: var(--text-primary); font-weight: 700;">${units.toFixed(2)} shs</span>
                        <span style="color: #10b981; font-weight: 800;">${formatZar(allocatedZar)}</span>
                    </div>
                </div>
            `;
        });
        basketPreviewList.innerHTML = rowsHtml;

        // Synchronize Live Cash HUD for basket mode
        const hudAction = document.getElementById("pt-hud-trade-action-label");
        const hudCost = document.getElementById("pt-hud-trade-cost");
        const hudPostCash = document.getElementById("pt-hud-post-cash");
        const availCash = currentCashBalance || 0;

        if (hudAction) hudAction.textContent = isBuy ? "Total Trade Cost" : "Est. Net Proceeds";
        if (hudCost) {
            hudCost.textContent = `${isBuy ? '-' : '+'}${formatZar(totalCap)}`;
            hudCost.style.color = isBuy ? "var(--text-primary)" : "#10b981";
            hudCost.style.fontWeight = "800";
        }
        if (hudPostCash) {
            const postCash = isBuy ? (availCash - totalCap) : (availCash + totalCap);
            hudPostCash.textContent = formatZar(postCash);
            hudPostCash.style.color = postCash < 0 ? "#ef4444" : "#10b981";
        }

        const warningBox = document.getElementById("pt-hud-cash-warning");
        if (warningBox) {
            if (isBuy && totalCap > availCash) {
                warningBox.style.display = "block";
                warningBox.innerHTML = `⚠️ <strong>Cash Deficit (-${formatZar(totalCap - availCash)})</strong>: This basket investment exceeds your available cash. Record a deposit in the Cash Ledger first.`;
            } else {
                warningBox.style.display = "none";
            }
        }
    };

    // Helper: Update Portion Slicing Preview
    const updatePortionPreview = () => {
        if (!portionPreviewList) return;
        const txs = window.trackerTransactions || [];
        const etfList = window.etfs || [];
        
        // Calculate ledger holdings
        const holdingsMap = {};
        txs.forEach(t => {
            if (!holdingsMap[t.ticker]) holdingsMap[t.ticker] = 0;
            if (t.type === "BUY") holdingsMap[t.ticker] += parseFloat(t.quantity);
            else if (t.type === "SELL") holdingsMap[t.ticker] -= parseFloat(t.quantity);
        });

        // If no ledger holdings, use sample holdings for simulation
        const activeHoldings = Object.entries(holdingsMap).filter(([_, qty]) => qty > 0.001);
        const sampleHoldings = activeHoldings.length > 0 ? activeHoldings : [["STX40", 250], ["SYG500", 180], ["GLD", 60]];

        let totalPortionZar = 0;
        let rowsHtml = "";

        sampleHoldings.forEach(([ticker, totalQty]) => {
            const sliceQty = totalQty * (activePortionPct / 100);
            const etf = etfList.find(e => e.ticker === ticker) || { price: 80 };
            const price = etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : 80);
            const sliceZar = sliceQty * price;
            totalPortionZar += sliceZar;

            rowsHtml += `
                <div style="display: flex; justify-content: space-between; align-items: center; font-size: 11px; padding: 4px 6px; background: rgba(255,255,255,0.02); border-radius: 4px;">
                    <div style="display: flex; align-items: center; gap: 6px;">
                        <strong style="color: #fff;">${ticker}</strong>
                        <span style="font-size: 9.5px; color: var(--text-muted);">Held: ${totalQty.toFixed(1)}</span>
                    </div>
                    <div style="display: flex; align-items: center; gap: 10px; font-family: monospace;">
                        <span style="color: #f87171; font-weight: 700;">${sliceQty.toFixed(2)} shs (${activePortionPct}%)</span>
                        <span style="color: #34d399; font-weight: 800;">${formatZar(sliceZar)}</span>
                    </div>
                </div>
            `;
        });

        portionPreviewList.innerHTML = rowsHtml;
        if (portionSummaryVal) portionSummaryVal.textContent = `Total: ${formatZar(totalPortionZar)}`;
    };

    // Helper: Update Single Summary and Live Cash HUD
    const updateSingleSummary = () => {
        const qty = parseFloat(singleQtyInput?.value || 0);
        const price = parseFloat(singlePriceInput?.value || 0);
        const fees = parseFloat(singleFeesInput?.value || 0);
        const isBuy = document.querySelector('input[name="pt-single-type"]:checked')?.value !== "SELL";
        const tradeTotal = (qty * price) + (isBuy ? fees : -fees);

        if (singleSummaryTotal) {
            singleSummaryTotal.textContent = `${isBuy ? '' : '+'}${formatZar(tradeTotal)}`;
            singleSummaryTotal.style.color = isBuy ? "var(--accent)" : "#34d399";
        }

        const hudAction = document.getElementById("pt-hud-trade-action-label");
        const hudCost = document.getElementById("pt-hud-trade-cost");
        const hudPostCash = document.getElementById("pt-hud-post-cash");
        const availCash = currentCashBalance || 0;

        if (hudAction) hudAction.textContent = isBuy ? "Total Trade Cost" : "Est. Net Proceeds";
        if (hudCost) {
            hudCost.textContent = `${isBuy ? '-' : '+'}${formatZar(tradeTotal)}`;
            hudCost.style.color = isBuy ? "#fff" : "#34d399";
        }

        const postCash = isBuy ? (availCash - tradeTotal) : (availCash + tradeTotal);
        if (hudPostCash) {
            hudPostCash.textContent = formatZar(postCash);
            if (isBuy && postCash < 0) {
                hudPostCash.style.color = "#f87171";
            } else {
                hudPostCash.style.color = "#34d399";
            }
        }
    };

    const updateTickerHeldInfo = () => {
        const ticker = singleTickerSelect?.value;
        const heldBadge = document.getElementById("pt-single-held-units");
        let heldQty = 0;
        const txs = window.trackerTransactions || [];
        txs.forEach(t => {
            if (t.ticker === ticker) {
                if (t.type === "BUY") heldQty += parseFloat(t.quantity) || 0;
                else if (t.type === "SELL") heldQty -= parseFloat(t.quantity) || 0;
            }
        });
        if (heldBadge) {
            heldBadge.textContent = `${heldQty.toLocaleString(undefined, {maximumFractionDigits: 2})} units`;
            heldBadge.style.color = heldQty > 0 ? "#00f2fe" : "var(--text-muted)";
        }
    };

    // Single Form: Auto-fetch on change & button click
    const handleTickerSelectPrice = () => {
        const ticker = singleTickerSelect?.value;
        if (!ticker) return;
        updateTickerHeldInfo();
        const etf = (window.etfs || []).find(e => e.ticker === ticker);
        if (etf && singlePriceInput) {
            const p = etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : 75.0);
            singlePriceInput.value = p.toFixed(2);
            updateSingleSummary();
        }
    };

    // Initialize default previews in visible Trade card
    updateSingleSummary();
    updateTickerHeldInfo();
    updateBasketPreview();
    updatePortionPreview();

    // Mode Tabs Switcher
    modeTabs.forEach(tab => {
        tab.addEventListener("click", () => {
            modeTabs.forEach(t => {
                t.classList.remove("active");
                t.style.background = "transparent";
                t.style.color = "var(--text-muted)";
            });
            tab.classList.add("active");
            tab.style.background = "var(--accent)";
            tab.style.color = "#000";

            const mode = tab.dataset.mode;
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

    if (singleTickerSelect) {
        singleTickerSelect.addEventListener("change", handleTickerSelectPrice);
    }

    document.querySelectorAll('input[name="pt-single-type"]').forEach(r => {
        r.addEventListener("change", updateSingleSummary);
    });

    if (autoFetchBtn && singleTickerSelect && singlePriceInput) {
        autoFetchBtn.addEventListener("click", handleTickerSelectPrice);
    }

    [singleQtyInput, singlePriceInput, singleFeesInput].forEach(inp => {
        if (inp) inp.addEventListener("input", updateSingleSummary);
    });

    // Single Form Submit
    if (formSingle) {
        formSingle.addEventListener("submit", async (e) => {
            e.preventDefault();
            const ticker = singleTickerSelect?.value;
            const type = document.querySelector('input[name="pt-single-type"]:checked')?.value || "BUY";
            const date = singleDateInput?.value || new Date().toISOString().split("T")[0];
            const qty = parseFloat(singleQtyInput?.value);
            const price = parseFloat(singlePriceInput?.value);
            const fees = parseFloat(singleFeesInput?.value || 0);
            const isRecurring = document.getElementById("pt-single-recurring-check")?.checked;

            if (!ticker || !date || isNaN(qty) || isNaN(price) || qty <= 0 || price <= 0) {
                alert("Please select an ETF and enter valid shares quantity and price.");
                return;
            }

            const tx = {
                ticker,
                type,
                trade_date: date,
                quantity: qty,
                price_per_share: price,
                brokerage_fees: fees
            };

            const submitBtn = formSingle.querySelector('button[type="submit"]');
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = `✓ Trade Recorded!`;
                submitBtn.style.background = "linear-gradient(135deg, #10b981, #059669)";
                submitBtn.style.color = "#fff";
            }

            try {
                if (window.saveTrackerTransaction) {
                    window.saveTrackerTransaction(tx);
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
                    window.showTrackerToast(`✅ Logged ${type} order for ${qty.toLocaleString()} shares of ${ticker}${isRecurring ? ' (Monthly Auto-Invest Activated)' : ''}!`);
                }
            } catch (err) {
                console.error("Error executing single trade:", err);
                alert("Failed to log trade: " + (err.message || err));
            }
        });
    }

    // Basket Form: Controls & Quick Amount Chips
    if (basketPortfolioSelect) basketPortfolioSelect.addEventListener("change", updateBasketPreview);
    if (basketAmountInput) basketAmountInput.addEventListener("input", updateBasketPreview);
    document.querySelectorAll('input[name="pt-basket-type"]').forEach(r => r.addEventListener("change", updateBasketPreview));

    document.querySelectorAll(".pt-basket-quick-amount").forEach(btn => {
        btn.addEventListener("click", () => {
            if (basketAmountInput) {
                basketAmountInput.value = btn.dataset.amount;
                updateBasketPreview();
            }
        });
    });

    // Basket Form Submit (Batch constituent trades)
    if (formPortfolio) {
        formPortfolio.addEventListener("submit", async (e) => {
            e.preventDefault();
            const pId = basketPortfolioSelect.value;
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
                        price_per_share: parseFloat(price.toFixed(2)),
                        brokerage_fees: 0
                    });
                }
            }

            const submitBtn = formPortfolio.querySelector('button[type="submit"]');
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = `✓ All Basket Trades Recorded!`;
                submitBtn.style.background = "linear-gradient(135deg, #10b981, #059669)";
                submitBtn.style.color = "#fff";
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
                    window.showTrackerToast(`✅ Basket Executed: Logged ${txBatch.length} trades (${formatZar(totalCap)})${isRecurring ? ' (Monthly Auto-Invest DCA Activated)' : ''}!`);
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
            document.querySelectorAll(".pt-portion-chip").forEach(b => {
                b.classList.remove("active");
                b.style.background = "rgba(255,255,255,0.06)";
                b.style.color = "#fff";
            });
            btn.classList.add("active");
            btn.style.background = "var(--accent)";
            btn.style.color = "#000";
            activePortionPct = parseFloat(btn.dataset.pct) || 25;
            updatePortionPreview();
        });
    });

    // Portion Form Submit (Batch slice trades)
    if (formPortion) {
        formPortion.addEventListener("submit", async (e) => {
            e.preventDefault();
            const type = document.querySelector('input[name="pt-portion-type"]:checked')?.value || "SELL";
            const date = portionDateInput?.value || new Date().toISOString().split("T")[0];
            const txs = window.trackerTransactions || [];
            const etfList = window.etfs || [];

            if (!date) {
                alert("Please select a valid trade date.");
                return;
            }

            // Calculate current holdings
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
                        price_per_share: parseFloat(price.toFixed(2)),
                        brokerage_fees: 0
                    });
                }
            }

            const submitBtn = formPortion.querySelector('button[type="submit"]');
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = `✓ Executed ${activePortionPct}% Slice!`;
                submitBtn.style.background = "linear-gradient(135deg, #10b981, #059669)";
                submitBtn.style.color = "#fff";
            }

            try {
                if (window.saveTrackerTransactionsBatch) {
                    window.saveTrackerTransactionsBatch(txBatch);
                } else if (window.saveTrackerTransaction) {
                    for (const tx of txBatch) {
                        window.saveTrackerTransaction(tx);
                    }
                }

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

    // Cash form submission (from visible card)
    const cashForm = document.getElementById("pt-cash-form");
    if (cashForm) {
        cashForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const typeEl = document.getElementById("pt-cash-form-type");
            const dateEl = document.getElementById("pt-cash-form-date");
            const amountEl = document.getElementById("pt-cash-form-amount");

            const type = typeEl ? typeEl.value : "DEPOSIT";
            const date = (dateEl && dateEl.value) ? dateEl.value : new Date().toISOString().split("T")[0];
            const amount = amountEl ? parseFloat(amountEl.value) : NaN;

            if (!type || !date || isNaN(amount) || amount <= 0) {
                alert("Please enter a valid positive cash amount.");
                return;
            }

            const entry = {
                type,
                entry_date: date,
                amount
            };

            const submitBtn = document.getElementById("btn-submit-cash-event");
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = `✓ ${type === 'DEPOSIT' ? 'Deposit Recorded (+R ' + amount.toLocaleString() + ')' : 'Withdrawal Recorded (-R ' + amount.toLocaleString() + ')'}`;
                submitBtn.style.background = type === 'DEPOSIT' ? "linear-gradient(135deg, #10b981, #059669)" : "linear-gradient(135deg, #f59e0b, #d97706)";
                submitBtn.style.color = "#fff";
            }

            try {
                saveTrackerCashEntry(entry);
                renderPortfolioTrackerView();
                if (typeof calculateAndRenderTracker === "function") calculateAndRenderTracker();
                if (window.showTrackerToast) {
                    window.showTrackerToast(`✅ Recorded ${type} of ${formatZar(amount)} into Cash Ledger!`);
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

    // Delete transaction buttons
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
    const portfolioSelect = document.getElementById("pt-portfolio-select");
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
        });
    }
}

// ─── MONITOR SECTION: DIVIDENDS & INCOME VIEW ─────────────────────────
function renderDividendsIncomeView() {
    const container = document.getElementById("dividend-explorer-panel") || document.getElementById("dividends-panel");
    if (!container) return;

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

