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

                const success = await saveTrackerTransaction(tx);
                if (success) {
                    recordTradeForm.reset();
                    tradeDateInput.value = chartAnchorDate || new Date().toISOString().split('T')[0];
                    tradeFeesInput.value = "0.00";
                    showTrackerStatus(`[success] Trade successfully logged! <strong>${type}</strong> ${qty.toLocaleString(undefined, {maximumFractionDigits:4})} shares of <strong>${ticker}</strong> @ ${formatZar(price)} (Total: ${formatZar((qty * price) + (type === 'BUY' ? fees : -fees))}).`, "success");
                }
            });
        }

        if (recordCashForm) {
            recordCashForm.addEventListener("submit", async (e) => {
                e.preventDefault();
                const type = cashTypeSelect.value;
                const date = cashDateInput.value;
                const amount = parseFloat(cashAmountInput.value);

                if (!type || !date || isNaN(amount)) {
                    showTrackerStatus("Please enter all required cash transaction details.", "error");
                    return;
                }

                if (type === 'WITHDRAW') {
                    if (amount > currentCashBalance) {
                        showTrackerStatus(`Insufficient cash balance! Available reserves: ${formatZar(currentCashBalance)}`, "error");
                        return;
                    }
                }

                const entry = {
                    user_id: null,
                    entry_date: date,
                    type: type,
                    amount: amount
                };

                const success = await saveTrackerCashEntry(entry);
                if (success) {
                    recordCashForm.reset();
                    cashDateInput.value = chartAnchorDate || new Date().toISOString().split('T')[0];
                    showTrackerStatus(`[success] Cash entry successfully logged! <strong>${type}</strong> of <strong>${formatZar(amount)}</strong>.`, "success");
                }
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

    function renderDividendRegistry() {
        const tableBody = document.getElementById("div-registry-table-body");
        if (!tableBody) return;
        tableBody.innerHTML = "";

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
            window.trackerTransactions = [];
            window.trackerCashLedger = [];
            calculateAndRenderTracker();
            return;
        }

        if (trackerSyncMode === "supabase") {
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
                        const etf = etfs.find(e => e.ticker === ticker);
                        return etf && etf.needsDbHistoryFetch;
                    });
                if (missingTickers.length > 0) {
                    await Promise.all(missingTickers.map(t => ensureEtfHistoryLoaded(t)));
                }
            } catch (err) {
                console.error("Failed to load tracker data from Supabase:", err);
                alert("Failed to sync with cloud. Falling back to local cache.");
                loadTrackerDataLocal();
            }
        } else {
            loadTrackerDataLocal();
        }

        calculateAndRenderTracker();
    }

    function loadTrackerDataLocal() {
        try {
            const userId = currentUser ? currentUser.id : "anonymous";
            const txs = localStorage.getItem("tracker_transactions_" + userId);
            const cash = localStorage.getItem("tracker_cash_ledger_" + userId);
            window.trackerTransactions = txs ? JSON.parse(txs) : [];
            window.trackerCashLedger = cash ? JSON.parse(cash) : [];
        } catch (e) {
            console.error("Failed to read local tracker storage:", e);
            window.trackerTransactions = [];
            window.trackerCashLedger = [];
        }
    }

    async function saveTrackerTransaction(tx) {
        if (!window.currentUser) return false;

        if (trackerSyncMode === "supabase") {
            try {
                const response = await fetch('/api/tracker/transaction', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ ...tx, user_id: getUserIdUuid() })
                });
                if (!response.ok) {
                    const errRes = await response.json();
                    throw new Error(errRes.error || `HTTP error! status: ${response.status}`);
                }
            } catch (err) {
                console.error("Failed to save transaction to Supabase:", err);
                showTrackerStatus(`[error] Cloud write failed! Transaction was not synced to Supabase. Error: ${err.message || err}`, "error");
                return false;
            }
        }
        
        if (trackerSyncMode === "local") {
            const userId = getUserIdUuid();
            tx.transaction_id = tx.transaction_id || genLocalId();
            trackerTransactions.push(tx);
            trackerTransactions.sort((a,b) => new Date(a.trade_date) - new Date(b.trade_date));
            localStorage.setItem("tracker_transactions_" + userId, JSON.stringify(trackerTransactions));
        }
        await loadTrackerData();
        return true;
    }

    async function saveTrackerCashEntry(entry) {
        if (!window.currentUser) return false;

        if (trackerSyncMode === "supabase") {
            try {
                const response = await fetch('/api/tracker/cash', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ ...entry, user_id: getUserIdUuid() })
                });
                if (!response.ok) {
                    const errRes = await response.json();
                    throw new Error(errRes.error || `HTTP error! status: ${response.status}`);
                }
            } catch (err) {
                console.error("Failed to save cash entry to Supabase:", err);
                showTrackerStatus(`[error] Cloud write failed! Cash event was not synced to Supabase. Error: ${err.message || err}`, "error");
                return false;
            }
        }

        if (trackerSyncMode === "local") {
            const userId = getUserIdUuid();
            entry.ledger_id = entry.ledger_id || genLocalId();
            trackerCashLedger.push(entry);
            trackerCashLedger.sort((a,b) => new Date(a.entry_date) - new Date(b.entry_date));
            localStorage.setItem("tracker_cash_ledger_" + userId, JSON.stringify(trackerCashLedger));
        }
        await loadTrackerData();
        return true;
    }

    async function deleteTrackerTransaction(id) {
        if (!window.currentUser) return;

        if (trackerSyncMode === "supabase") {
            try {
                const response = await fetch('/api/tracker/transaction/delete', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ transaction_id: id })
                });
                if (!response.ok) {
                    const errRes = await response.json();
                    throw new Error(errRes.error || `HTTP error! status: ${response.status}`);
                }
            } catch (err) {
                console.error("Failed to delete transaction from Supabase:", err);
                showTrackerStatus(`[error] Failed to delete transaction from cloud database. Error: ${err.message || err}`, "error");
                return;
            }
        } else {
            const userId = getUserIdUuid();
            window.trackerTransactions = trackerTransactions.filter(t => t.transaction_id !== id);
            localStorage.setItem("tracker_transactions_" + userId, JSON.stringify(trackerTransactions));
        }
        await loadTrackerData();
    }

    async function deleteTrackerCashEntry(id) {
        if (!window.currentUser) return;

        if (trackerSyncMode === "supabase") {
            try {
                const response = await fetch('/api/tracker/cash/delete', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ ledger_id: id })
                });
                if (!response.ok) {
                    const errRes = await response.json();
                    throw new Error(errRes.error || `HTTP error! status: ${response.status}`);
                }
            } catch (err) {
                console.error("Failed to delete cash entry from Supabase:", err);
                showTrackerStatus(`[error] Failed to delete cash record from cloud database. Error: ${err.message || err}`, "error");
                return;
            }
        } else {
            const userId = getUserIdUuid();
            window.trackerCashLedger = trackerCashLedger.filter(c => c.ledger_id !== id);
            localStorage.setItem("tracker_cash_ledger_" + userId, JSON.stringify(trackerCashLedger));
        }
        await loadTrackerData();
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

        activeDividends.forEach(div => {
            const ticker = div.ticker;
            const ldt = div.last_day_to_trade;
            const payDate = div.payment_date;
            const rate = parseFloat(div.rate_cents) / 100; // convert cents to ZAR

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

        trPortfolioVal.textContent = formatZar(totalMarketValue);
        trPortfolioSub.textContent = `${totalCurrentSharesHeld.toLocaleString(undefined, {maximumFractionDigits:2})} shares held`;
        trCashBal.textContent = formatZar(finalCashBalance);
        trTotalAssets.textContent = formatZar(totalAssetsValue);
        trBookVal.textContent = formatZar(totalBookValue);
        trBookSub.textContent = `Cost basis of open assets`;

        const unrealizedSign = totalUnrealizedPlVal >= 0 ? "+" : "";
        trUnrealizedPl.textContent = `${unrealizedSign}${formatZar(totalUnrealizedPlVal)} (${unrealizedSign}${totalUnrealizedPlPct.toFixed(2)}%)`;
        trUnrealizedPl.className = `kpi-value ${totalUnrealizedPlVal >= 0 ? 'pos-change' : 'neg-change'}`;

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
        trRealizedPl.textContent = `${realizedSign}${formatZar(totalRealizedPl)}`;
        trRealizedPl.className = `kpi-value ${totalRealizedPl >= 0 ? 'pos-change' : 'neg-change'}`;

        trDividendsVal.textContent = formatZar(totalDividends);
        const dripReinvestedPct = dripEnabled ? 100 : 0;
        trDividendsSub.textContent = `${dripReinvestedPct}% DRIP reinvested`;

        renderHoldingsTable(holdings);
        renderTradesTable(txs, simulatedDividends);
        renderCashTable(cashLogs);
    }

    function formatZar(val) {
        return "R" + val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function showTrackerStatus(message, statusType = 'info') {
        const statusArea = document.getElementById("tracker-status-message-area");
        const statusText = document.getElementById("tracker-status-text");
        const statusIcon = document.getElementById("tracker-status-icon");

        if (!statusArea || !statusText || !statusIcon) return;

        statusText.innerHTML = message;
        statusArea.classList.remove("hide");

        if (statusType === 'success') {
            statusArea.style.background = "rgba(16, 185, 129, 0.08)";
            statusArea.style.borderColor = "rgba(16, 185, 129, 0.3)";
            statusArea.style.color = "#34d399";
            statusIcon.setAttribute("data-lucide", "check-circle");
        } else if (statusType === 'error') {
            statusArea.style.background = "rgba(239, 68, 68, 0.08)";
            statusArea.style.borderColor = "rgba(239, 68, 68, 0.3)";
            statusArea.style.color = "#f87171";
            statusIcon.setAttribute("data-lucide", "alert-triangle");
        } else {
            statusArea.style.background = "rgba(0, 242, 254, 0.05)";
            statusArea.style.borderColor = "rgba(0, 242, 254, 0.2)";
            statusArea.style.color = "var(--accent)";
            statusIcon.setAttribute("data-lucide", "info");
        }

        if (window.lucide) window.lucide.createIcons();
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


// ─── Global Bindings ───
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
window.saveTrackerCashEntry = saveTrackerCashEntry;
window.deleteTrackerTransaction = deleteTrackerTransaction;
window.deleteTrackerCashEntry = deleteTrackerCashEntry;
window.genLocalId = genLocalId;
window.calculateAndRenderTracker = calculateAndRenderTracker;
window.formatZar = formatZar;
window.showTrackerStatus = showTrackerStatus;
window.renderHoldingsTable = renderHoldingsTable;
window.renderTradesTable = renderTradesTable;
window.renderCashTable = renderCashTable;
window.handleAutoFetchPrice = handleAutoFetchPrice;
window.initTrackerEventListeners = initTrackerEventListeners;

export {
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
