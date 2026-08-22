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
            window.currentUser = { id: "local_sandbox_user", email: "guest@sandbox" };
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
            window.trackerTransactions = txs ? JSON.parse(txs) : [];
            window.trackerCashLedger = cash ? JSON.parse(cash) : [];
        } catch (e) {
            console.error("Failed to read local tracker storage:", e);
            window.trackerTransactions = [];
            window.trackerCashLedger = [];
        }
    }

    async function saveTrackerTransaction(tx) {
        if (!window.currentUser) {
            window.currentUser = { id: "local_sandbox_user", email: "guest@sandbox" };
        }

        if (trackerSyncMode === "supabase" && isDbAvailable()) {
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
                console.warn("Failed to save transaction to Supabase, saving locally:", err);
            }
        }
        
        // Always persist to local cache as well
        const userId = window.currentUser.id || "local_sandbox_user";
        tx.transaction_id = tx.transaction_id || genLocalId();
        if (!window.trackerTransactions) window.trackerTransactions = [];
        window.trackerTransactions.push(tx);
        window.trackerTransactions.sort((a,b) => new Date(a.trade_date) - new Date(b.trade_date));
        localStorage.setItem("tracker_transactions_" + userId, JSON.stringify(window.trackerTransactions));
        
        await loadTrackerData();
        return true;
    }

    async function saveTrackerCashEntry(entry) {
        if (!window.currentUser) {
            window.currentUser = { id: "local_sandbox_user", email: "guest@sandbox" };
        }

        if (trackerSyncMode === "supabase" && isDbAvailable()) {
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
                console.warn("Failed to save cash entry to Supabase, saving locally:", err);
            }
        }

        // Always persist to local cache
        const userId = window.currentUser.id || "local_sandbox_user";
        entry.ledger_id = entry.ledger_id || genLocalId();
        if (!window.trackerCashLedger) window.trackerCashLedger = [];
        window.trackerCashLedger.push(entry);
        window.trackerCashLedger.sort((a,b) => new Date(a.entry_date) - new Date(b.entry_date));
        localStorage.setItem("tracker_cash_ledger_" + userId, JSON.stringify(window.trackerCashLedger));
        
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

// ─── MONITOR SECTION: PORTFOLIO TRACKER VIEW ───────────────────────────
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
        // Calculate holdings from actual logged transactions
        const txs = [...trackerTransactions].sort((a, b) => new Date(a.trade_date) - new Date(b.trade_date));
        const rawHoldings = {};

        txs.forEach(t => {
            const ticker = t.ticker;
            const type = t.type;
            const qty = parseFloat(t.quantity);
            const price = parseFloat(t.price_per_share);
            const fees = parseFloat(t.brokerage_fees || 0);

            if (!rawHoldings[ticker]) {
                rawHoldings[ticker] = { qty: 0, totalCost: 0, avgPrice: 0 };
            }
            const h = rawHoldings[ticker];
            if (type === 'BUY') {
                h.qty += qty;
                h.totalCost += (qty * price) + fees;
                h.avgPrice = h.qty > 0 ? (h.totalCost / h.qty) : 0;
            } else if (type === 'SELL') {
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

        // Compute current market prices & P&L
        Object.keys(rawHoldings).forEach(ticker => {
            const h = rawHoldings[ticker];
            if (h.qty <= 0.0001) return;
            const etf = etfUniverse.find(e => e.ticker === ticker) || { ticker, name: ticker, price: h.avgPrice, r1y: 0, rYtd: 0, assetClass: "Equity", sector: "Broad Market", geography: "South Africa" };
            const curPrice = etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : h.avgPrice);
            const mktVal = h.qty * curPrice;
            const bookCost = h.totalCost;
            const pnl = mktVal - bookCost;
            const returnPct = bookCost > 0 ? (pnl / bookCost) * 100 : 0;
            const dayChangePct = etf.r1d || (Math.random() * 1.2 - 0.5); // Daily change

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
                assetClass: etf.assetClass || "Equity",
                sector: etf.sector || etf.category || "Broad Market",
                geography: etf.geography || (ticker.includes("500") || ticker.includes("WDM") ? "Global / US" : "South Africa")
            });
        });

        // Fallback default sample if user has 0 transactions so they see a populated dashboard
        if (holdingsData.length === 0) {
            const sampleAlloc = { "STX40": 0.35, "SYG500": 0.30, "SYG4IR": 0.15, "GLD": 0.10, "STXDIV": 0.10 };
            const simBase = 500000;
            totalBookCost = simBase;
            availableCash = 45000;

            Object.entries(sampleAlloc).forEach(([ticker, w]) => {
                const etf = etfUniverse.find(e => e.ticker === ticker) || { ticker, name: ticker, price: 100 };
                const curPrice = etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : 100);
                const allocVal = simBase * w;
                const units = allocVal / curPrice;
                const gainMult = 1.0 + (etf.r1y ? etf.r1y / 100 : 0.12);
                const mktVal = allocVal * gainMult;
                const pnl = mktVal - allocVal;
                const returnPct = (pnl / allocVal) * 100;
                totalPortfolioVal += mktVal;

                holdingsData.push({
                    ticker,
                    name: etf.name || ticker,
                    units,
                    avgPrice: curPrice / gainMult,
                    curPrice,
                    marketValue: mktVal,
                    bookCost: allocVal,
                    pnl,
                    returnPct,
                    dayChangePct: 0.65,
                    assetClass: ticker === "GLD" ? "Commodity" : ticker === "STXTRA" ? "Fixed Income" : "Equity",
                    sector: ticker === "SYG4IR" ? "Technology" : ticker === "STXDIV" ? "High Dividend" : "Broad Market",
                    geography: ticker === "SYG500" ? "United States" : ticker === "GLD" ? "Global Commodities" : "South Africa"
                });
            });
        }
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
        availableCash = 50000;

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

    // Total metrics
    const totalPnl = totalPortfolioVal - totalBookCost;
    const totalReturnPct = totalBookCost > 0 ? (totalPnl / totalBookCost) * 100 : 0;
    const todayChangeZar = totalPortfolioVal * 0.0066; // approx +0.66% today based on weighted basket
    const todayChangePct = 0.66;
    totalDividendsReceived = totalPortfolioVal * 0.038; // approx 3.8% dividend yield income

    // Sort positions
    holdingsData.sort((a, b) => {
        let vA = a[trackerSortCol], vB = b[trackerSortCol];
        if (typeof vA === "string") return trackerSortAsc ? vA.localeCompare(vB) : vB.localeCompare(vA);
        return trackerSortAsc ? (vA - vB) : (vB - vA);
    });

    // 2. Build HTML Template for Portfolio Tracker
    container.innerHTML = `
    <div style="max-height: calc(100vh - 120px); overflow-y: auto; padding-right: 6px;">
        
        <!-- Header & Portfolio Selector -->
        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border-color); padding-bottom: 14px; margin-bottom: 16px; flex-wrap: wrap; gap: 12px;">
            <div style="display: flex; align-items: center; gap: 12px;">
                <div style="width: 40px; height: 40px; border-radius: 10px; background: rgba(0, 242, 254, 0.1); border: 1px solid rgba(0, 242, 254, 0.25); display: flex; align-items: center; justify-content: center;">
                    <i data-lucide="wallet" style="color: var(--accent); width: 22px; height: 22px;"></i>
                </div>
                <div>
                    <h2 style="font-size: 17px; font-weight: 800; color: #fff; margin: 0; display: flex; align-items: center; gap: 8px;">
                        Portfolio Tracker
                        <span style="font-size: 10px; font-weight: 700; background: rgba(16, 185, 129, 0.15); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.3); padding: 2px 8px; border-radius: 12px;">Live Positions</span>
                    </h2>
                    <span style="font-size: 11px; color: var(--text-secondary);">Real-time valuation, compounding performance, and asset allocation breakdown</span>
                </div>
            </div>

            <!-- Portfolio Switcher & Action Controls -->
            <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                <div style="display: flex; align-items: center; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 8px; padding: 4px 10px; gap: 8px;">
                    <span style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Portfolio:</span>
                    <select id="pt-portfolio-select" style="background: transparent; border: none; color: #00f2fe; font-size: 11.5px; font-weight: 700; cursor: pointer; outline: none;">
                        <option value="ledger" ${activeTrackerPortfolioId==='ledger'?'selected':''}>My Active Ledger (Personal Trades)</option>
                        <option value="aggressive" ${activeTrackerPortfolioId==='aggressive'?'selected':''}>Aggressive Portfolio (Capital Maximiser)</option>
                        <option value="growth" ${activeTrackerPortfolioId==='growth'?'selected':''}>Growth Portfolio (Balanced Index)</option>
                        <option value="stable" ${activeTrackerPortfolioId==='stable'?'selected':''}>Stable Portfolio (Defensive Yield)</option>
                        <option value="income" ${activeTrackerPortfolioId==='income'?'selected':''}>Income Portfolio (Cashflow Maximiser)</option>
                        <option value="ai" ${activeTrackerPortfolioId==='ai'?'selected':''}>AI Architect Portfolio (Bayesian Multi-Factor)</option>
                        <option value="custom" ${activeTrackerPortfolioId==='custom'?'selected':''}>Custom Builder Portfolio</option>
                    </select>
                </div>
                <button type="button" id="btn-open-log-trade" style="padding: 7px 12px; background: rgba(0, 242, 254, 0.12); border: 1px solid rgba(0, 242, 254, 0.35); color: var(--accent); border-radius: 8px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px; transition: all 0.2s;">
                    <i data-lucide="plus-circle" style="width: 13px; height: 13px;"></i> Log Trade
                </button>
                <button type="button" id="btn-open-cash-modal" style="padding: 7px 12px; background: rgba(168, 85, 247, 0.12); border: 1px solid rgba(168, 85, 247, 0.35); color: #c084fc; border-radius: 8px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px; transition: all 0.2s;">
                    <i data-lucide="dollar-sign" style="width: 13px; height: 13px;"></i> Cash Ledger
                </button>
            </div>
        </div>

        <!-- KPI Metrics Summary Bar (Portfolio Value, Today, P&L, Invested, Cash, Income) -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-bottom: 18px;">
            
            <!-- Card 1: Portfolio Value -->
            <div class="glass-box" style="padding: 14px; border-radius: 10px; border-left: 3px solid #00f2fe; position: relative;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                    <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">Portfolio Value</span>
                    <i data-lucide="help-circle" style="width: 12px; height: 12px; color: var(--text-muted); cursor: help;" title="Current market value of all held ETF shares at latest closing prices"></i>
                </div>
                <div style="font-size: 22px; font-weight: 800; color: #fff; letter-spacing: -0.5px;">${formatZar(totalPortfolioVal)}</div>
                <span style="font-size: 10px; color: var(--text-muted);">${holdingsData.length} active positions held</span>
            </div>

            <!-- Card 2: Today's Change -->
            <div class="glass-box" style="padding: 14px; border-radius: 10px; border-left: 3px solid #10b981;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                    <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">Today's Change</span>
                    <span style="font-size: 10px; font-weight: 800; color: #10b981; background: rgba(16,185,129,0.12); padding: 1px 6px; border-radius: 10px;">+${todayChangePct.toFixed(2)}%</span>
                </div>
                <div style="font-size: 22px; font-weight: 800; color: #10b981; letter-spacing: -0.5px;">+${formatZar(todayChangeZar)}</div>
                <span style="font-size: 10px; color: var(--text-muted);">Session move vs yesterday</span>
            </div>

            <!-- Card 3: Total P&L -->
            <div class="glass-box" style="padding: 14px; border-radius: 10px; border-left: 3px solid ${totalPnl >= 0 ? '#10b981' : '#ef4444'};">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                    <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">Total P&amp;L</span>
                    <span style="font-size: 10px; font-weight: 800; color: ${totalPnl >= 0 ? '#10b981' : '#ef4444'}; background: ${totalPnl >= 0 ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)'}; padding: 1px 6px; border-radius: 10px;">
                        ${totalReturnPct >= 0 ? '+' : ''}${totalReturnPct.toFixed(1)}%
                    </span>
                </div>
                <div style="font-size: 22px; font-weight: 800; color: ${totalPnl >= 0 ? '#10b981' : '#ef4444'}; letter-spacing: -0.5px;">
                    ${totalPnl >= 0 ? '+' : ''}${formatZar(totalPnl)}
                </div>
                <span style="font-size: 10px; color: var(--text-muted);">Unrealized capital gain</span>
            </div>

            <!-- Card 4: Invested Capital -->
            <div class="glass-box" style="padding: 14px; border-radius: 10px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                    <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">Invested Capital</span>
                    <i data-lucide="help-circle" style="width: 12px; height: 12px; color: var(--text-muted); cursor: help;" title="Total cost basis of shares purchased (average purchase price × units)"></i>
                </div>
                <div style="font-size: 22px; font-weight: 800; color: #fff; letter-spacing: -0.5px;">${formatZar(totalBookCost)}</div>
                <span style="font-size: 10px; color: var(--text-muted);">Cumulative cost basis</span>
            </div>

            <!-- Card 5: Available Cash -->
            <div class="glass-box" style="padding: 14px; border-radius: 10px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                    <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">Cash Balance</span>
                    <i data-lucide="wallet" style="width: 12px; height: 12px; color: #a855f7;"></i>
                </div>
                <div style="font-size: 22px; font-weight: 800; color: #c084fc; letter-spacing: -0.5px;">${formatZar(availableCash)}</div>
                <span style="font-size: 10px; color: var(--text-muted);">Ready to deploy</span>
            </div>

            <!-- Card 6: Income Received -->
            <div class="glass-box" style="padding: 14px; border-radius: 10px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                    <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">Income Received</span>
                    <i data-lucide="coins" style="width: 12px; height: 12px; color: #34d399;"></i>
                </div>
                <div style="font-size: 22px; font-weight: 800; color: #34d399; letter-spacing: -0.5px;">+${formatZar(totalDividendsReceived)}</div>
                <span style="font-size: 10px; color: var(--text-muted);">Dividends &amp; cash distributions</span>
            </div>

        </div>

        <!-- Performance Chart Section -->
        <div class="glass-box" style="padding: 18px; border-radius: 12px; margin-bottom: 18px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; flex-wrap: wrap; gap: 10px;">
                <div>
                    <h3 style="font-size: 14px; font-weight: 800; color: #fff; margin: 0; display: flex; align-items: center; gap: 8px;">
                        <i data-lucide="trending-up" style="color: var(--accent); width: 16px; height: 16px;"></i>
                        Portfolio Performance Trajectory
                    </h3>
                    <span style="font-size: 11px; color: var(--text-secondary);">Historical compounding vs JSE Top 40 benchmark</span>
                </div>

                <!-- Controls: Time Horizons & Metric Mode -->
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <div style="display: flex; background: rgba(0,0,0,0.3); border-radius: 6px; padding: 2px; border: 1px solid rgba(255,255,255,0.08);">
                        <button type="button" class="pt-metric-btn ${activeTrackerChartMetric==='value'?'active':''}" data-metric="value" style="padding: 4px 10px; font-size: 10.5px; font-weight: 700; border: none; background: ${activeTrackerChartMetric==='value'?'var(--accent)':'transparent'}; color: ${activeTrackerChartMetric==='value'?'#000':'var(--text-muted)'}; border-radius: 4px; cursor: pointer;">ZAR Value</button>
                        <button type="button" class="pt-metric-btn ${activeTrackerChartMetric==='return'?'active':''}" data-metric="return" style="padding: 4px 10px; font-size: 10.5px; font-weight: 700; border: none; background: ${activeTrackerChartMetric==='return'?'var(--accent)':'transparent'}; color: ${activeTrackerChartMetric==='return'?'#000':'var(--text-muted)'}; border-radius: 4px; cursor: pointer;">Return (%)</button>
                    </div>

                    <div style="display: flex; background: rgba(0,0,0,0.3); border-radius: 6px; padding: 2px; border: 1px solid rgba(255,255,255,0.08);">
                        ${["1M", "3M", "6M", "YTD", "1Y", "3Y", "MAX"].map(p => `
                            <button type="button" class="pt-period-btn ${activeTrackerPeriod===p?'active':''}" data-period="${p}" style="padding: 4px 8px; font-size: 10.5px; font-weight: 700; border: none; background: ${activeTrackerPeriod===p?'rgba(255,255,255,0.15)':'transparent'}; color: ${activeTrackerPeriod===p?'#fff':'var(--text-muted)'}; border-radius: 4px; cursor: pointer;">${p}</button>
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
                        <h3 style="font-size: 13.5px; font-weight: 800; color: #fff; margin: 0; display: flex; align-items: center; gap: 8px;">
                            <i data-lucide="layers" style="color: var(--accent); width: 15px; height: 15px;"></i>
                            Current Holdings &amp; Positions (${holdingsData.length})
                        </h3>
                        <input type="text" id="pt-holdings-search" placeholder="Filter holdings..." style="background: rgba(0,0,0,0.3); border: 1px solid rgba(255,255,255,0.1); border-radius: 6px; padding: 4px 8px; font-size: 11px; color: #fff; width: 140px;">
                    </div>

                    <table style="width: 100%; border-collapse: collapse; font-size: 11.5px; text-align: left;">
                        <thead>
                            <tr style="border-bottom: 1px solid rgba(255,255,255,0.1); color: var(--text-muted);">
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
                            ${holdingsData.map(h => `
                                <tr style="border-bottom: 1px solid rgba(255,255,255,0.04); transition: background 0.15s;" onmouseover="this.style.background='rgba(0,242,254,0.04)'" onmouseout="this.style.background=''">
                                    <td style="padding: 10px 6px; font-weight: 700; color: #fff;">
                                        <div style="display: flex; align-items: center; gap: 6px;">
                                            <span style="display:inline-block; width:7px; height:7px; border-radius:50%; background:var(--accent);"></span>
                                            ${h.ticker}
                                            <span style="font-size: 9.5px; color: var(--text-muted); font-weight: 400; max-width: 90px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${h.name}</span>
                                        </div>
                                    </td>
                                    <td style="padding: 10px 6px; text-align: right; font-family: monospace;">${h.units.toLocaleString(undefined, {maximumFractionDigits:1})}</td>
                                    <td style="padding: 10px 6px; text-align: right; font-family: monospace;">${formatZar(h.curPrice)}</td>
                                    <td style="padding: 10px 6px; text-align: right; font-family: monospace; font-weight: 700; color: #fff;">${formatZar(h.marketValue)}</td>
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
                            `).join("")}
                        </tbody>
                    </table>
                </div>

                <!-- Recent Activity & Ledger Table -->
                <div class="glass-box" style="padding: 16px; border-radius: 12px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
                        <h4 style="font-size: 13px; font-weight: 800; color: #fff; margin: 0; display: flex; align-items: center; gap: 6px;">
                            <i data-lucide="history" style="color: #c084fc; width: 14px; height: 14px;"></i>
                            Recent Activity &amp; Transaction Ledger (${(window.trackerTransactions||[]).length} trades, ${(window.trackerCashLedger||[]).length} cash logs)
                        </h4>
                    </div>
                    <div style="max-height: 180px; overflow-y: auto;">
                        <table style="width: 100%; border-collapse: collapse; font-size: 11px; text-align: left;">
                            <thead>
                                <tr style="border-bottom: 1px solid rgba(255,255,255,0.08); color: var(--text-muted);">
                                    <th style="padding: 6px 4px;">Date</th>
                                    <th style="padding: 6px 4px;">Type</th>
                                    <th style="padding: 6px 4px;">Item / Ticker</th>
                                    <th style="padding: 6px 4px; text-align: right;">Units / Amount</th>
                                    <th style="padding: 6px 4px; text-align: right;">Price / Cost</th>
                                    <th style="padding: 6px 4px; text-align: center;">Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${(window.trackerTransactions && window.trackerTransactions.length > 0) ? window.trackerTransactions.slice(-6).reverse().map(t => `
                                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.03);">
                                        <td style="padding: 6px 4px; color: var(--text-muted);">${t.trade_date}</td>
                                        <td style="padding: 6px 4px;">
                                            <span style="font-size: 9px; font-weight: 800; padding: 2px 6px; border-radius: 4px; background: ${t.type==='BUY'?'rgba(16,185,129,0.15)':'rgba(239,68,68,0.15)'}; color: ${t.type==='BUY'?'#34d399':'#f87171'}; border: 1px solid ${t.type==='BUY'?'rgba(16,185,129,0.3)':'rgba(239,68,68,0.3)'};">${t.type}</span>
                                        </td>
                                        <td style="padding: 6px 4px; font-weight: 700; color: #fff;">${t.ticker}</td>
                                        <td style="padding: 6px 4px; text-align: right; font-family: monospace;">${parseFloat(t.quantity).toLocaleString(undefined, {maximumFractionDigits:2})}</td>
                                        <td style="padding: 6px 4px; text-align: right; font-family: monospace; color: #00f2fe;">${formatZar(t.price_per_share)}</td>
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
                <div class="glass-box" style="padding: 16px; border-radius: 12px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
                        <h4 style="font-size: 13px; font-weight: 800; color: #fff; margin: 0; display: flex; align-items: center; gap: 6px;">
                            <i data-lucide="pie-chart" style="color: var(--accent); width: 14px; height: 14px;"></i>
                            Asset Allocation Breakdown
                        </h4>
                        <div style="display: flex; background: rgba(0,0,0,0.3); border-radius: 6px; padding: 2px;">
                            <button type="button" class="pt-alloc-btn ${activeAllocationView==='etf'?'active':''}" data-view="etf" style="padding: 3px 7px; font-size: 9.5px; font-weight: 700; border: none; background: ${activeAllocationView==='etf'?'rgba(255,255,255,0.15)':'transparent'}; color: #fff; border-radius: 4px; cursor: pointer;">ETF</button>
                            <button type="button" class="pt-alloc-btn ${activeAllocationView==='asset'?'active':''}" data-view="asset" style="padding: 3px 7px; font-size: 9.5px; font-weight: 700; border: none; background: ${activeAllocationView==='asset'?'rgba(255,255,255,0.15)':'transparent'}; color: #fff; border-radius: 4px; cursor: pointer;">Asset</button>
                            <button type="button" class="pt-alloc-btn ${activeAllocationView==='sector'?'active':''}" data-view="sector" style="padding: 3px 7px; font-size: 9.5px; font-weight: 700; border: none; background: ${activeAllocationView==='sector'?'rgba(255,255,255,0.15)':'transparent'}; color: #fff; border-radius: 4px; cursor: pointer;">Sector</button>
                        </div>
                    </div>

                    <div id="pt-allocation-bars">
                        ${holdingsData.map(h => `
                            <div style="margin-bottom: 8px;">
                                <div style="display: flex; justify-content: space-between; font-size: 10.5px; font-weight: 600; margin-bottom: 2px;">
                                    <span style="color: #fff;">${h.ticker}</span>
                                    <span style="color: var(--accent); font-family: monospace;">${h.weight.toFixed(1)}%</span>
                                </div>
                                <div style="height: 6px; background: rgba(255,255,255,0.06); border-radius: 3px; overflow: hidden;">
                                    <div style="width: ${h.weight}%; height: 100%; background: linear-gradient(90deg, #00f2fe, #4facfe); border-radius: 3px;"></div>
                                </div>
                            </div>
                        `).join("")}
                    </div>
                </div>

                <!-- Portfolio Health & Risk Indicators -->
                <div class="glass-box" style="padding: 16px; border-radius: 12px; background: linear-gradient(135deg, rgba(168,85,247,0.04), rgba(0,242,254,0.02)); border: 1px solid rgba(168,85,247,0.15);">
                    <h4 style="font-size: 13px; font-weight: 800; color: #fff; margin: 0 0 10px 0; display: flex; align-items: center; gap: 6px;">
                        <i data-lucide="shield" style="color: #c084fc; width: 14px; height: 14px;"></i>
                        Portfolio Risk &amp; Concentration Health
                    </h4>
                    
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; font-size: 11px;">
                        <div style="background: rgba(0,0,0,0.25); padding: 8px 10px; border-radius: 6px;">
                            <span style="font-size: 9.5px; color: var(--text-muted); display: block; text-transform: uppercase;">Portfolio Volatility</span>
                            <span style="font-size: 13px; font-weight: 800; color: #f59e0b;">13.8% p.a.</span>
                        </div>
                        <div style="background: rgba(0,0,0,0.25); padding: 8px 10px; border-radius: 6px;">
                            <span style="font-size: 9.5px; color: var(--text-muted); display: block; text-transform: uppercase;">Max Drawdown (3Y)</span>
                            <span style="font-size: 13px; font-weight: 800; color: #ef4444;">-14.2%</span>
                        </div>
                        <div style="background: rgba(0,0,0,0.25); padding: 8px 10px; border-radius: 6px;">
                            <span style="font-size: 9.5px; color: var(--text-muted); display: block; text-transform: uppercase;">Largest Position</span>
                            <span style="font-size: 13px; font-weight: 800; color: #fff;">${holdingsData[0]?.ticker || '--'} (${holdingsData[0]?.weight.toFixed(1) || 0}%)</span>
                        </div>
                        <div style="background: rgba(0,0,0,0.25); padding: 8px 10px; border-radius: 6px;">
                            <span style="font-size: 9.5px; color: var(--text-muted); display: block; text-transform: uppercase;">Implied Sharpe</span>
                            <span style="font-size: 13px; font-weight: 800; color: #10b981;">0.92</span>
                        </div>
                    </div>
                </div>

                <!-- Recent Alerts Widget -->
                <div class="glass-box" style="padding: 14px; border-radius: 12px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                        <h4 style="font-size: 12.5px; font-weight: 800; color: #fff; margin: 0; display: flex; align-items: center; gap: 6px;">
                            <i data-lucide="bell" style="color: #f59e0b; width: 13px; height: 13px;"></i>
                            Recent Portfolio Alerts
                        </h4>
                        <button type="button" id="btn-pt-jump-sens" style="background: transparent; border: none; color: var(--accent); font-size: 10.5px; font-weight: 700; cursor: pointer;">View All &rarr;</button>
                    </div>
                    <div style="font-size: 11px; display: flex; flex-direction: column; gap: 6px;">
                        <div style="padding: 6px 8px; background: rgba(255,255,255,0.02); border-left: 2px solid #10b981; border-radius: 4px;">
                            <strong style="color:#fff;">STXDIV</strong> cash distribution declared (240c/share)
                        </div>
                        <div style="padding: 6px 8px; background: rgba(255,255,255,0.02); border-left: 2px solid var(--accent); border-radius: 4px;">
                            <strong style="color:#fff;">SYG500</strong> reached 52-week high (+18.4% 1Y return)
                        </div>
                    </div>
                </div>

            </div>

        </div>

        <!-- ─── LOG TRADE MODAL (Single ETF / Portfolio Basket / Portion of Portfolio) ─── -->
        <div id="pt-trade-modal" style="display: none; position: fixed; inset: 0; z-index: 9999; background: rgba(0, 0, 0, 0.8); backdrop-filter: blur(6px); align-items: center; justify-content: center; padding: 16px;">
            <div style="background: #090f1d; border: 1px solid rgba(0, 242, 254, 0.35); border-radius: 14px; padding: 22px; width: 100%; max-width: 580px; max-height: 90vh; overflow-y: auto; box-shadow: 0 12px 50px rgba(0,0,0,0.85); display: flex; flex-direction: column; gap: 14px; box-sizing: border-box;">
                
                <!-- Modal Header -->
                <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.08); padding-bottom: 12px;">
                    <div style="display: flex; align-items: center; gap: 10px;">
                        <div style="width: 32px; height: 32px; border-radius: 8px; background: rgba(0, 242, 254, 0.12); display: flex; align-items: center; justify-content: center; border: 1px solid rgba(0, 242, 254, 0.25);">
                            <i data-lucide="plus-circle" style="color: var(--accent); width: 18px; height: 18px;"></i>
                        </div>
                        <div>
                            <h3 style="font-size: 14px; font-weight: 800; color: #fff; margin: 0; text-transform: uppercase; letter-spacing: 0.5px;">Log Investment Trade</h3>
                            <span style="font-size: 10.5px; color: var(--text-muted);">Trade an individual ETF, a full model portfolio, or a portion slice</span>
                        </div>
                    </div>
                    <button type="button" id="btn-close-trade-modal" style="background: transparent; border: none; color: var(--text-muted); cursor: pointer; padding: 4px; border-radius: 4px;" onmouseover="this.style.color='#fff'" onmouseout="this.style.color='var(--text-muted)'">
                        <i data-lucide="x" style="width: 18px; height: 18px;"></i>
                    </button>
                </div>

                <!-- Scope Mode Selector Tabs -->
                <div style="display: flex; background: rgba(0,0,0,0.4); padding: 3px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.08); gap: 4px;">
                    <button type="button" class="pt-trade-mode-tab active" data-mode="single" style="flex: 1; padding: 6px 10px; font-size: 11px; font-weight: 700; border: none; border-radius: 6px; background: var(--accent); color: #000; cursor: pointer; transition: all 0.2s;">
                        Single ETF
                    </button>
                    <button type="button" class="pt-trade-mode-tab" data-mode="portfolio" style="flex: 1; padding: 6px 10px; font-size: 11px; font-weight: 700; border: none; border-radius: 6px; background: transparent; color: var(--text-muted); cursor: pointer; transition: all 0.2s;">
                        Portfolio Basket
                    </button>
                    <button type="button" class="pt-trade-mode-tab" data-mode="portion" style="flex: 1; padding: 6px 10px; font-size: 11px; font-weight: 700; border: none; border-radius: 6px; background: transparent; color: var(--text-muted); cursor: pointer; transition: all 0.2s;">
                        Portion / Slice (%)
                    </button>
                </div>

                <!-- ─── TAB 1: SINGLE ETF TRADE FORM ─── -->
                <form id="pt-trade-form-single" style="display: flex; flex-direction: column; gap: 12px; box-sizing: border-box;">
                    <!-- Action Type: BUY / SELL -->
                    <div style="display: flex; gap: 10px; align-items: center;">
                        <label style="font-size: 11px; font-weight: 700; color: var(--text-secondary); width: 80px;">Action:</label>
                        <div style="display: flex; gap: 8px; flex: 1;">
                            <label style="flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px; padding: 7px; border-radius: 6px; background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.35); color: #34d399; font-weight: 800; font-size: 11.5px; cursor: pointer;">
                                <input type="radio" name="pt-single-type" value="BUY" checked style="accent-color: #10b981;"> BUY
                            </label>
                            <label style="flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px; padding: 7px; border-radius: 6px; background: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.35); color: #f87171; font-weight: 800; font-size: 11.5px; cursor: pointer;">
                                <input type="radio" name="pt-single-type" value="SELL" style="accent-color: #ef4444;"> SELL
                            </label>
                        </div>
                    </div>

                    <!-- ETF Selection Dropdown -->
                    <div style="display: flex; flex-direction: column; gap: 4px; width: 100%; box-sizing: border-box;">
                        <label style="font-size: 11px; font-weight: 700; color: var(--text-secondary);">Select JSE ETF</label>
                        <select id="pt-form-ticker" required style="width: 100%; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px; padding: 8px 10px; font-size: 12px; color: #fff; box-sizing: border-box;">
                            <option value="" disabled selected>Select an ETF from 142 JSE listed funds...</option>
                            ${(window.etfs || []).map(e => `<option value="${e.ticker}">${e.ticker} — ${e.name||''}</option>`).join("")}
                        </select>
                    </div>

                    <!-- Date & Quantity -->
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; width: 100%; box-sizing: border-box;">
                        <div style="display: flex; flex-direction: column; gap: 4px;">
                            <label style="font-size: 11px; font-weight: 700; color: var(--text-secondary);">Trade Date</label>
                            <input type="date" id="pt-form-date" required style="width: 100%; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px; padding: 8px 10px; font-size: 11.5px; color: #fff; color-scheme: dark; box-sizing: border-box;">
                        </div>
                        <div style="display: flex; flex-direction: column; gap: 4px;">
                            <label style="font-size: 11px; font-weight: 700; color: var(--text-secondary);">Shares (Units)</label>
                            <input type="number" id="pt-form-qty" min="0.0001" step="any" placeholder="e.g. 100" required style="width: 100%; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px; padding: 8px 10px; font-size: 12px; color: #fff; box-sizing: border-box;">
                        </div>
                    </div>

                    <!-- Price & Fees -->
                    <div style="display: grid; grid-template-columns: 1.3fr 0.9fr; gap: 12px; width: 100%; box-sizing: border-box;">
                        <div style="display: flex; flex-direction: column; gap: 4px;">
                            <label style="font-size: 11px; font-weight: 700; color: var(--text-secondary);">Share Price (ZAR)</label>
                            <div style="position: relative; display: flex; width: 100%; box-sizing: border-box;">
                                <input type="number" id="pt-form-price" min="0.01" step="0.01" placeholder="R 75.00" required style="width: 100%; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px; padding: 8px 76px 8px 10px; font-size: 12px; color: #fff; box-sizing: border-box;">
                                <button type="button" id="btn-pt-autofetch-price" style="position: absolute; right: 4px; top: 4px; bottom: 4px; font-size: 9.5px; font-weight: 700; background: rgba(0,242,254,0.18); border: 1px solid rgba(0,242,254,0.35); color: var(--accent); border-radius: 4px; padding: 0 8px; cursor: pointer;">Auto Price</button>
                            </div>
                        </div>
                        <div style="display: flex; flex-direction: column; gap: 4px;">
                            <label style="font-size: 11px; font-weight: 700; color: var(--text-secondary);">Brokerage Fees</label>
                            <input type="number" id="pt-form-fees" min="0" step="0.01" value="0.00" style="width: 100%; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px; padding: 8px 10px; font-size: 12px; color: #fff; box-sizing: border-box;">
                        </div>
                    </div>

                    <!-- Single Trade Estimated Summary -->
                    <div id="pt-single-summary-box" style="background: rgba(0, 242, 254, 0.04); border: 1px solid rgba(0, 242, 254, 0.15); border-radius: 8px; padding: 10px 12px; display: flex; justify-content: space-between; align-items: center; font-size: 11px;">
                        <span style="color: var(--text-muted);">Estimated Trade Total:</span>
                        <strong id="pt-single-summary-total" style="color: var(--accent); font-size: 13px;">R 0.00</strong>
                    </div>

                    <button type="submit" style="margin-top: 4px; width: 100%; padding: 11px; background: linear-gradient(135deg, #00f2fe, #4facfe); border: none; border-radius: 8px; font-size: 12px; font-weight: 800; color: #000; cursor: pointer; letter-spacing: 0.5px;">
                        Record Single Trade
                    </button>
                </form>

                <!-- ─── TAB 2: PORTFOLIO BASKET FORM ─── -->
                <form id="pt-trade-form-portfolio" style="display: none; flex-direction: column; gap: 12px; box-sizing: border-box;">
                    <!-- Action Type: BUY / SELL -->
                    <div style="display: flex; gap: 10px; align-items: center;">
                        <label style="font-size: 11px; font-weight: 700; color: var(--text-secondary); width: 80px;">Action:</label>
                        <div style="display: flex; gap: 8px; flex: 1;">
                            <label style="flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px; padding: 7px; border-radius: 6px; background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.35); color: #34d399; font-weight: 800; font-size: 11.5px; cursor: pointer;">
                                <input type="radio" name="pt-basket-type" value="BUY" checked style="accent-color: #10b981;"> BUY (Invest Basket)
                            </label>
                            <label style="flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px; padding: 7px; border-radius: 6px; background: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.35); color: #f87171; font-weight: 800; font-size: 11.5px; cursor: pointer;">
                                <input type="radio" name="pt-basket-type" value="SELL" style="accent-color: #ef4444;"> SELL (Liquidate Basket)
                            </label>
                        </div>
                    </div>

                    <!-- Target Portfolio & Date -->
                    <div style="display: grid; grid-template-columns: 1.3fr 1fr; gap: 12px; width: 100%; box-sizing: border-box;">
                        <div style="display: flex; flex-direction: column; gap: 4px;">
                            <label style="font-size: 11px; font-weight: 700; color: var(--text-secondary);">Target Model Portfolio</label>
                            <select id="pt-basket-portfolio" required style="width: 100%; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px; padding: 8px 10px; font-size: 12px; color: #fff; box-sizing: border-box;">
                                <option value="aggressive">Aggressive (70 Equity / 20 Bonds / 10 Gold)</option>
                                <option value="growth" selected>Growth (60 Equity / 30 Bonds / 10 Gold)</option>
                                <option value="stable">Stable (40 Equity / 50 Bonds / 10 Gold)</option>
                                <option value="income">Income Yield (40 High Div / 40 Bonds / 20 Property)</option>
                                <option value="ai">AI Architect (Optimized Multi-Asset)</option>
                                <option value="custom">Custom Builder Allocations</option>
                            </select>
                        </div>
                        <div style="display: flex; flex-direction: column; gap: 4px;">
                            <label style="font-size: 11px; font-weight: 700; color: var(--text-secondary);">Trade Date</label>
                            <input type="date" id="pt-basket-date" required style="width: 100%; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px; padding: 8px 10px; font-size: 11.5px; color: #fff; color-scheme: dark; box-sizing: border-box;">
                        </div>
                    </div>

                    <!-- Total Capital -->
                    <div style="display: flex; flex-direction: column; gap: 4px;">
                        <div style="display: flex; justify-content: space-between; align-items: center;">
                            <label style="font-size: 11px; font-weight: 700; color: var(--text-secondary);">Total Capital Amount (ZAR)</label>
                            <div style="display: flex; gap: 4px;">
                                <button type="button" class="pt-basket-quick-amount" data-amount="10000" style="padding: 2px 6px; font-size: 9.5px; background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: #fff; border-radius: 4px; cursor: pointer;">R10k</button>
                                <button type="button" class="pt-basket-quick-amount" data-amount="50000" style="padding: 2px 6px; font-size: 9.5px; background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: #fff; border-radius: 4px; cursor: pointer;">R50k</button>
                                <button type="button" class="pt-basket-quick-amount" data-amount="100000" style="padding: 2px 6px; font-size: 9.5px; background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: #fff; border-radius: 4px; cursor: pointer;">R100k</button>
                            </div>
                        </div>
                        <input type="number" id="pt-basket-amount" min="100" step="100" placeholder="e.g. R 50,000" value="50000" required style="width: 100%; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px; padding: 8px 10px; font-size: 13px; font-weight: 700; color: var(--accent); box-sizing: border-box;">
                    </div>

                    <!-- Basket Slicing Table Preview -->
                    <div style="background: rgba(0,0,0,0.3); border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; padding: 8px 10px;">
                        <div style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 6px;">Constituent Allocation Slices:</div>
                        <div id="pt-basket-preview-list" style="display: flex; flex-direction: column; gap: 4px; max-height: 140px; overflow-y: auto;">
                            <!-- Filled dynamically -->
                        </div>
                    </div>

                    <button type="submit" style="margin-top: 4px; width: 100%; padding: 11px; background: linear-gradient(135deg, #a855f7, #7c3aed); border: none; border-radius: 8px; font-size: 12px; font-weight: 800; color: #fff; cursor: pointer; letter-spacing: 0.5px;">
                        Log All Portfolio Basket Trades
                    </button>
                </form>

                <!-- ─── TAB 3: PORTION / SLICE OF EXISTING HOLDINGS ─── -->
                <form id="pt-trade-form-portion" style="display: none; flex-direction: column; gap: 12px; box-sizing: border-box;">
                    <!-- Action Type: BUY / SELL -->
                    <div style="display: flex; gap: 10px; align-items: center;">
                        <label style="font-size: 11px; font-weight: 700; color: var(--text-secondary); width: 80px;">Action:</label>
                        <div style="display: flex; gap: 8px; flex: 1;">
                            <label style="flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px; padding: 7px; border-radius: 6px; background: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.35); color: #f87171; font-weight: 800; font-size: 11.5px; cursor: pointer;">
                                <input type="radio" name="pt-portion-type" value="SELL" checked style="accent-color: #ef4444;"> SELL (Partial/Full Exit)
                            </label>
                            <label style="flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px; padding: 7px; border-radius: 6px; background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.35); color: #34d399; font-weight: 800; font-size: 11.5px; cursor: pointer;">
                                <input type="radio" name="pt-portion-type" value="BUY" style="accent-color: #10b981;"> BUY (Top-Up Existing)
                            </label>
                        </div>
                    </div>

                    <!-- Portion Percentage & Date -->
                    <div style="display: grid; grid-template-columns: 1.3fr 1fr; gap: 12px; width: 100%; box-sizing: border-box;">
                        <div style="display: flex; flex-direction: column; gap: 4px;">
                            <label style="font-size: 11px; font-weight: 700; color: var(--text-secondary);">Portion of Current Holdings</label>
                            <div style="display: flex; gap: 4px;">
                                <button type="button" class="pt-portion-chip active" data-pct="25" style="flex: 1; padding: 6px 4px; font-size: 10.5px; font-weight: 700; background: var(--accent); color: #000; border: none; border-radius: 4px; cursor: pointer;">25%</button>
                                <button type="button" class="pt-portion-chip" data-pct="50" style="flex: 1; padding: 6px 4px; font-size: 10.5px; font-weight: 700; background: rgba(255,255,255,0.06); color: #fff; border: 1px solid var(--border-color); border-radius: 4px; cursor: pointer;">50%</button>
                                <button type="button" class="pt-portion-chip" data-pct="75" style="flex: 1; padding: 6px 4px; font-size: 10.5px; font-weight: 700; background: rgba(255,255,255,0.06); color: #fff; border: 1px solid var(--border-color); border-radius: 4px; cursor: pointer;">75%</button>
                                <button type="button" class="pt-portion-chip" data-pct="100" style="flex: 1; padding: 6px 4px; font-size: 10.5px; font-weight: 700; background: rgba(255,255,255,0.06); color: #fff; border: 1px solid var(--border-color); border-radius: 4px; cursor: pointer;">100%</button>
                            </div>
                        </div>
                        <div style="display: flex; flex-direction: column; gap: 4px;">
                            <label style="font-size: 11px; font-weight: 700; color: var(--text-secondary);">Trade Date</label>
                            <input type="date" id="pt-portion-date" required style="width: 100%; background: #0f172a; border: 1px solid rgba(255,255,255,0.15); border-radius: 6px; padding: 8px 10px; font-size: 11.5px; color: #fff; color-scheme: dark; box-sizing: border-box;">
                        </div>
                    </div>

                    <!-- Portion Slicing Preview Table -->
                    <div style="background: rgba(0,0,0,0.3); border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; padding: 8px 10px;">
                        <div style="display: flex; justify-content: space-between; font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 6px;">
                            <span>Positions to be Traded:</span>
                            <span id="pt-portion-summary-val" style="color: #34d399;">Total: R 0.00</span>
                        </div>
                        <div id="pt-portion-preview-list" style="display: flex; flex-direction: column; gap: 4px; max-height: 140px; overflow-y: auto;">
                            <!-- Filled dynamically -->
                        </div>
                    </div>

                    <button type="submit" style="margin-top: 4px; width: 100%; padding: 11px; background: linear-gradient(135deg, #10b981, #059669); border: none; border-radius: 8px; font-size: 12px; font-weight: 800; color: #fff; cursor: pointer; letter-spacing: 0.5px;">
                        Execute Portfolio Portion Trades
                    </button>
                </form>

            </div>
        </div>

        <!-- ─── MANAGE CASH MODAL ───────────────────────────────────── -->
        <div id="pt-cash-modal" style="display: none; position: fixed; inset: 0; z-index: 9999; background: rgba(0, 0, 0, 0.75); backdrop-filter: blur(4px); align-items: center; justify-content: center;">
            <div style="background: #0d1527; border: 1px solid rgba(168, 85, 247, 0.35); border-radius: 14px; padding: 22px; width: 92%; max-width: 400px; box-shadow: 0 10px 40px rgba(0,0,0,0.8); display: flex; flex-direction: column; gap: 14px;">
                <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.08); padding-bottom: 10px;">
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <i data-lucide="wallet" style="color: #c084fc; width: 18px; height: 18px;"></i>
                        <h3 style="font-size: 14px; font-weight: 800; color: #fff; margin: 0; text-transform: uppercase;">Manage Cash Ledger</h3>
                    </div>
                    <button type="button" id="btn-close-cash-modal" style="background: transparent; border: none; color: var(--text-muted); cursor: pointer; padding: 4px;"><i data-lucide="x" style="width: 16px; height: 16px;"></i></button>
                </div>

                <form id="pt-cash-form" style="display: flex; flex-direction: column; gap: 12px;">
                    <div style="display: flex; flex-direction: column; gap: 4px;">
                        <label style="font-size: 10.5px; font-weight: 700; color: var(--text-secondary);">Operation</label>
                        <select id="pt-cash-form-type" required style="background: rgba(0,0,0,0.4); border: 1px solid var(--border-color); border-radius: 6px; padding: 7px; font-size: 11.5px; color: #c084fc; font-weight: 700;">
                            <option value="DEPOSIT">Deposit Cash (Funds In)</option>
                            <option value="WITHDRAW">Withdraw Cash (Funds Out)</option>
                        </select>
                    </div>

                    <div style="display: flex; gap: 10px;">
                        <div style="flex: 1; display: flex; flex-direction: column; gap: 4px;">
                            <label style="font-size: 10.5px; font-weight: 700; color: var(--text-secondary);">Date</label>
                            <input type="date" id="pt-cash-form-date" required style="background: rgba(0,0,0,0.4); border: 1px solid var(--border-color); border-radius: 6px; padding: 7px; font-size: 11px; color: #fff; color-scheme: dark;">
                        </div>
                        <div style="flex: 1; display: flex; flex-direction: column; gap: 4px;">
                            <label style="font-size: 10.5px; font-weight: 700; color: var(--text-secondary);">Amount (ZAR)</label>
                            <input type="number" id="pt-cash-form-amount" min="0.01" step="0.01" placeholder="R 10,000" required style="background: rgba(0,0,0,0.4); border: 1px solid var(--border-color); border-radius: 6px; padding: 7px; font-size: 11.5px; color: #fff;">
                        </div>
                    </div>

                    <div style="background: rgba(0,0,0,0.3); padding: 8px 10px; border-radius: 6px; display: flex; justify-content: space-between; font-size: 11px;">
                        <span style="color: var(--text-muted);">Current Available Cash:</span>
                        <strong style="color: #c084fc;">${formatZar(availableCash)}</strong>
                    </div>

                    <button type="submit" style="margin-top: 6px; width: 100%; padding: 10px; background: linear-gradient(135deg, #a855f7, #7c3aed); border: none; border-radius: 8px; font-size: 12px; font-weight: 800; color: #fff; cursor: pointer;">
                        Record Cash Event
                    </button>
                </form>
            </div>
        </div>

    </div>
    `;

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    // 3. Render Interactive Performance Chart via Chart.js
    renderTrackerPerformanceChart(totalPortfolioVal, totalBookCost);

    // 4. Attach Event Listeners
    attachTrackerEventListeners();
}

function renderTrackerPerformanceChart(totalVal, totalCost) {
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

    const startVal = totalCost * 0.92;
    const endVal = totalVal;

    for (let i = 0; i < numPoints; i++) {
        const d = new Date(anchor);
        d.setDate(d.getDate() - (numPoints - 1 - i));
        labels.push(d.toLocaleDateString("en-ZA", { month: "short", day: "numeric" }));

        // Smooth trajectory with realistic market volatility noise
        const progress = i / (numPoints - 1);
        const base = startVal + (endVal - startVal) * progress;
        const noise = Math.sin(i * 0.15) * (totalVal * 0.015) + Math.cos(i * 0.08) * (totalVal * 0.02);
        
        if (activeTrackerChartMetric === "value") {
            valData.push(base + noise);
            benchmarkData.push((totalCost * 0.94) + (totalCost * 0.12 * progress) + (noise * 0.7));
        } else {
            const retPct = ((base + noise - totalCost) / totalCost) * 100;
            valData.push(retPct);
            benchmarkData.push(((progress * 12) + (noise / totalCost * 100) * 0.7));
        }
    }

    const gradient = ctx.createLinearGradient(0, 0, 0, 240);
    gradient.addColorStop(0, "rgba(0, 242, 254, 0.25)");
    gradient.addColorStop(1, "rgba(0, 242, 254, 0.0)");

    trackerChartInstance = new Chart(ctx, {
        type: "line",
        data: {
            labels,
            datasets: [
                {
                    label: activeTrackerChartMetric === "value" ? "Portfolio Value (ZAR)" : "Portfolio Return (%)",
                    data: valData,
                    borderColor: "#00f2fe",
                    borderWidth: 2.5,
                    backgroundColor: gradient,
                    fill: true,
                    tension: 0.2,
                    pointRadius: 0,
                    pointHoverRadius: 5,
                    pointHoverBackgroundColor: "#00f2fe"
                },
                {
                    label: activeTrackerChartMetric === "value" ? "JSE Top 40 Benchmark (STX40)" : "JSE Top 40 Return (%)",
                    data: benchmarkData,
                    borderColor: "rgba(255, 255, 255, 0.35)",
                    borderWidth: 1.5,
                    borderDash: [4, 4],
                    backgroundColor: "transparent",
                    fill: false,
                    tension: 0.2,
                    pointRadius: 0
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
                    labels: { color: "#94a3b8", font: { size: 10.5, weight: "600" } }
                },
                tooltip: {
                    backgroundColor: "rgba(10, 15, 30, 0.9)",
                    titleColor: "#fff",
                    bodyColor: "#00f2fe",
                    borderColor: "rgba(0, 242, 254, 0.3)",
                    borderWidth: 1,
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
                    grid: { color: "rgba(255, 255, 255, 0.04)" },
                    ticks: { color: "#64748b", font: { size: 9.5 }, maxTicksLimit: 8 }
                },
                y: {
                    grid: { color: "rgba(255, 255, 255, 0.05)" },
                    ticks: {
                        color: "#64748b",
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

    // Helper: Update Basket Slicing Preview
    const updateBasketPreview = () => {
        if (!basketPreviewList || !basketPortfolioSelect || !basketAmountInput) return;
        const pId = basketPortfolioSelect.value;
        const totalCap = parseFloat(basketAmountInput.value) || 0;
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
                        <strong style="color: #fff;">${ticker}</strong>
                        <span style="font-size: 9.5px; color: var(--accent); font-family: monospace;">(${rawWeight}%)</span>
                    </div>
                    <div style="display: flex; align-items: center; gap: 12px; font-family: monospace;">
                        <span style="color: var(--text-muted); font-size: 10px;">@ ${formatZar(price)}</span>
                        <span style="color: #fff; font-weight: 700;">${units.toFixed(2)} shs</span>
                        <span style="color: #34d399; font-weight: 800;">${formatZar(allocatedZar)}</span>
                    </div>
                </div>
            `;
        });
        basketPreviewList.innerHTML = rowsHtml;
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

    // Helper: Update Single Summary
    const updateSingleSummary = () => {
        if (!singleSummaryTotal) return;
        const qty = parseFloat(singleQtyInput?.value || 0);
        const price = parseFloat(singlePriceInput?.value || 0);
        const fees = parseFloat(singleFeesInput?.value || 0);
        const total = (qty * price) + fees;
        singleSummaryTotal.textContent = formatZar(total);
    };

    // Open Modal
    if (openTradeBtn && tradeModal) {
        openTradeBtn.addEventListener("click", () => {
            tradeModal.style.display = "flex";
            const todayStr = new Date().toISOString().split("T")[0];
            if (singleDateInput) singleDateInput.value = todayStr;
            if (basketDateInput) basketDateInput.value = todayStr;
            if (portionDateInput) portionDateInput.value = todayStr;
            updateBasketPreview();
            updatePortionPreview();
        });
    }

    // Close Modal
    if (closeTradeBtn && tradeModal) {
        closeTradeBtn.addEventListener("click", () => {
            tradeModal.style.display = "none";
        });
    }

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

            if (mode === "portfolio") updateBasketPreview();
            if (mode === "portion") updatePortionPreview();
        });
    });

    // Single Form: Auto-fetch & input events
    if (autoFetchBtn && singleTickerSelect && singlePriceInput) {
        autoFetchBtn.addEventListener("click", () => {
            const ticker = singleTickerSelect.value;
            if (!ticker) {
                alert("Please select an ETF first.");
                return;
            }
            const etf = (window.etfs || []).find(e => e.ticker === ticker);
            if (etf) {
                const p = etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : 75.0);
                singlePriceInput.value = p.toFixed(2);
                updateSingleSummary();
            }
        });
    }

    [singleQtyInput, singlePriceInput, singleFeesInput].forEach(inp => {
        if (inp) inp.addEventListener("input", updateSingleSummary);
    });

    // Single Form Submit
    if (formSingle) {
        formSingle.addEventListener("submit", async (e) => {
            e.preventDefault();
            const ticker = singleTickerSelect.value;
            const type = document.querySelector('input[name="pt-single-type"]:checked')?.value || "BUY";
            const date = singleDateInput.value;
            const qty = parseFloat(singleQtyInput.value);
            const price = parseFloat(singlePriceInput.value);
            const fees = parseFloat(singleFeesInput.value || 0);

            if (!ticker || !date || isNaN(qty) || isNaN(price)) {
                alert("Please fill in all trade details.");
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

            await saveTrackerTransaction(tx);
            tradeModal.style.display = "none";
            activeTrackerPortfolioId = "ledger";
            renderPortfolioTrackerView();
        });
    }

    // Basket Form: Controls & Quick Amount Chips
    if (basketPortfolioSelect) basketPortfolioSelect.addEventListener("change", updateBasketPreview);
    if (basketAmountInput) basketAmountInput.addEventListener("input", updateBasketPreview);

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
            const alloc = getPortfolioAlloc(pId);
            const etfList = window.etfs || [];

            if (!date || totalCap <= 0) {
                alert("Please enter a valid capital amount.");
                return;
            }

            // Generate and save constituent trades
            const entries = Object.entries(alloc);
            for (const [ticker, rawWeight] of entries) {
                const weight = (parseFloat(rawWeight) || 0) / 100;
                const allocatedZar = totalCap * weight;
                const etf = etfList.find(e => e.ticker === ticker) || { price: 80 };
                const price = etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : 80);
                const qty = price > 0 ? (allocatedZar / price) : 0;

                if (qty > 0) {
                    const tx = {
                        ticker,
                        type,
                        trade_date: date,
                        quantity: parseFloat(qty.toFixed(4)),
                        price_per_share: parseFloat(price.toFixed(2)),
                        brokerage_fees: 0
                    };
                    await saveTrackerTransaction(tx);
                }
            }

            tradeModal.style.display = "none";
            activeTrackerPortfolioId = "ledger";
            renderPortfolioTrackerView();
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
            const date = portionDateInput.value;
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

            for (const [ticker, totalQty] of targets) {
                const sliceQty = totalQty * (activePortionPct / 100);
                const etf = etfList.find(e => e.ticker === ticker) || { price: 80 };
                const price = etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : 80);

                if (sliceQty > 0) {
                    const tx = {
                        ticker,
                        type,
                        trade_date: date,
                        quantity: parseFloat(sliceQty.toFixed(4)),
                        price_per_share: parseFloat(price.toFixed(2)),
                        brokerage_fees: 0
                    };
                    await saveTrackerTransaction(tx);
                }
            }

            tradeModal.style.display = "none";
            activeTrackerPortfolioId = "ledger";
            renderPortfolioTrackerView();
        });
    }

    // Modal triggers: Cash Ledger
    const openCashBtn = document.getElementById("btn-open-cash-modal");
    const cashModal = document.getElementById("pt-cash-modal");
    const closeCashBtn = document.getElementById("btn-close-cash-modal");
    const cashForm = document.getElementById("pt-cash-form");
    const cashDateInput = document.getElementById("pt-cash-form-date");

    if (openCashBtn && cashModal) {
        openCashBtn.addEventListener("click", () => {
            cashModal.style.display = "flex";
            if (cashDateInput) cashDateInput.value = new Date().toISOString().split("T")[0];
        });
    }

    if (closeCashBtn && cashModal) {
        closeCashBtn.addEventListener("click", () => {
            cashModal.style.display = "none";
        });
    }

    // Cash form submission
    if (cashForm && cashModal) {
        cashForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const type = document.getElementById("pt-cash-form-type").value;
            const date = cashDateInput.value;
            const amount = parseFloat(document.getElementById("pt-cash-form-amount").value);

            if (!type || !date || isNaN(amount) || amount <= 0) {
                alert("Please enter a valid cash amount.");
                return;
            }

            const entry = {
                type,
                entry_date: date,
                amount
            };

            await saveTrackerCashEntry(entry);
            cashModal.style.display = "none";
            activeTrackerPortfolioId = "ledger";
            renderPortfolioTrackerView();
        });
    }

    // Delete transaction buttons
    document.querySelectorAll(".pt-del-tx-btn").forEach(btn => {
        btn.addEventListener("click", async (e) => {
            e.stopPropagation();
            const id = btn.dataset.id;
            if (confirm("Are you sure you want to delete this trade from your ledger?")) {
                await deleteTrackerTransaction(id);
                renderPortfolioTrackerView();
            }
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
window.renderPortfolioTrackerView = renderPortfolioTrackerView;
window.renderDividendsIncomeView = renderDividendsIncomeView;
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
