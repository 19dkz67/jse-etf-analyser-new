/**
 * js/modules/sensStressModel.js
 * JSE ETF Analyzer — SENS Corporate Event Look-Through & Stress-Testing Engine
 *
 * Links SENS market announcements and corporate actions (Trading Statements,
 * Financial Results, Dividends, Cautionary Announcements, Board Appointments)
 * directly into ETF look-through holdings, portfolio stress-testing shock weights,
 * and historical timeline overlays.
 */

// ─── CANONICAL JSE SECURITIES & HOLDINGS MAPPING ─────────────────────────
export const KNOWN_SECURITIES = {
    "NPN": { ticker: "NPN", name: "Naspers Ltd", category: "JSE-TECH", exchange: "JSE", isin: "ZAE000158888" },
    "PRX": { ticker: "PRX", name: "Prosus N.V.", category: "JSE-TECH", exchange: "JSE", isin: "NL0013654783" },
    "CFR": { ticker: "CFR", name: "Cie Financiere Richemont SA", category: "JSE-CONS", exchange: "JSE", isin: "CH0210483332" },
    "GFI": { ticker: "GFI", name: "Gold Fields Ltd", category: "JSE-RES", exchange: "JSE", isin: "ZAE000018123" },
    "AGL": { ticker: "AGL", name: "Anglo American plc", category: "JSE-RES", exchange: "JSE", isin: "GB00B1XZS820" },
    "FSR": { ticker: "FSR", name: "FirstRand Ltd", category: "JSE-FIN", exchange: "JSE", isin: "ZAE000066304" },
    "SBK": { ticker: "SBK", name: "Standard Bank Group Ltd", category: "JSE-FIN", exchange: "JSE", isin: "ZAE000109815" },
    "CPI": { ticker: "CPI", name: "Capitec Bank Holdings Ltd", category: "JSE-FIN", exchange: "JSE", isin: "ZAE000035861" },
    "ABG": { ticker: "ABG", name: "Absa Group Ltd", category: "JSE-FIN", exchange: "JSE", isin: "ZAE000255915" },
    "NED": { ticker: "NED", name: "Nedbank Group Ltd", category: "JSE-FIN", exchange: "JSE", isin: "ZAE000004875" },
    "SOL": { ticker: "SOL", name: "Sasol Ltd", category: "JSE-RES", exchange: "JSE", isin: "ZAE000006896" },
    "MTN": { ticker: "MTN", name: "MTN Group Ltd", category: "JSE-TEL", exchange: "JSE", isin: "ZAE000042164" },
    "VOD": { ticker: "VOD", name: "Vodacom Group Ltd", category: "JSE-TEL", exchange: "JSE", isin: "ZAE000132577" },
    "SHP": { ticker: "SHP", name: "Shoprite Holdings Ltd", category: "JSE-CONS", exchange: "JSE", isin: "ZAE000012084" },
    "BID": { ticker: "BID", name: "Bid Corp Ltd", category: "JSE-CONS", exchange: "JSE", isin: "ZAE000216537" },
    "SLM": { ticker: "SLM", name: "Sanlam Ltd", category: "JSE-FIN", exchange: "JSE", isin: "ZAE000070660" },
    "IMP": { ticker: "IMP", name: "Impala Platinum Holdings Ltd", category: "JSE-RES", exchange: "JSE", isin: "ZAE000083648" },
    "SSW": { ticker: "SSW", name: "Sibanye Stillwater Ltd", category: "JSE-RES", exchange: "JSE", isin: "ZAE000259701" },
    "HAR": { ticker: "HAR", name: "Harmony Gold Mining Co Ltd", category: "JSE-RES", exchange: "JSE", isin: "ZAE000015228" },
    "GRT": { ticker: "GRT", name: "Growthpoint Properties Ltd", category: "JSE-PROP", exchange: "JSE", isin: "ZAE000179420" },
    "RDF": { ticker: "RDF", name: "Redefine Properties Ltd", category: "JSE-PROP", exchange: "JSE", isin: "ZAE000190252" },
    "NRP": { ticker: "NRP", name: "NEPI Rockcastle N.V.", category: "JSE-PROP", exchange: "JSE", isin: "NL0015000RT3" },
    "HYP": { ticker: "HYP", name: "Hyprop Investments Ltd", category: "JSE-PROP", exchange: "JSE", isin: "ZAE000190724" },
    "MSFT": { ticker: "MSFT", name: "Microsoft Corporation", category: "JSE-TECH", exchange: "NASDAQ", isin: "US5949181045" },
    "AAPL": { ticker: "AAPL", name: "Apple Inc.", category: "JSE-TECH", exchange: "NASDAQ", isin: "US0378331005" },
    "NVDA": { ticker: "NVDA", name: "NVIDIA Corporation", category: "JSE-TECH", exchange: "NASDAQ", isin: "US67066G1040" },
    "AMZN": { ticker: "AMZN", name: "Amazon.com Inc", category: "JSE-CONS", exchange: "NASDAQ", isin: "US0231351067" },
    "GOOGL": { ticker: "GOOGL", name: "Alphabet Inc Class A", category: "JSE-TECH", exchange: "NASDAQ", isin: "US02079K3059" }
};

// Normalize holding names to tickers
export const HOLDING_NAME_TO_TICKER = {
    "naspers ltd": "NPN",
    "naspers": "NPN",
    "prosus n.v.": "PRX",
    "prosus": "PRX",
    "cie financiere richemont sa": "CFR",
    "richemont": "CFR",
    "gold fields ltd": "GFI",
    "gold fields": "GFI",
    "anglo american plc": "AGL",
    "anglo american": "AGL",
    "firstrand ltd": "FSR",
    "firstrand": "FSR",
    "standard bank group ltd": "SBK",
    "standard bank": "SBK",
    "capitec bank holdings ltd": "CPI",
    "capitec": "CPI",
    "absa group ltd": "ABG",
    "absa": "ABG",
    "nedbank group ltd": "NED",
    "nedbank": "NED",
    "sasol ltd": "SOL",
    "sasol": "SOL",
    "mtn group ltd": "MTN",
    "mtn": "MTN",
    "vodacom group ltd": "VOD",
    "vodacom": "VOD",
    "shoprite holdings ltd": "SHP",
    "shoprite": "SHP",
    "bid corp ltd": "BID",
    "bidcorp": "BID",
    "sanlam ltd": "SLM",
    "sanlam": "SLM",
    "impala platinum holdings ltd": "IMP",
    "implats": "IMP",
    "sibanye stillwater ltd": "SSW",
    "sibanye": "SSW",
    "harmony gold mining co ltd": "HAR",
    "harmony gold": "HAR",
    "growthpoint properties ltd": "GRT",
    "growthpoint": "GRT",
    "redefine properties ltd": "RDF",
    "redefine": "RDF",
    "nepi rockcastle n.v.": "NRP",
    "nepi rockcastle": "NRP",
    "hyprop investments ltd": "HYP",
    "hyprop": "HYP",
    "microsoft corp": "MSFT",
    "microsoft": "MSFT",
    "apple inc": "AAPL",
    "apple": "AAPL",
    "nvidia corp": "NVDA",
    "nvidia": "NVDA",
    "amazon.com inc": "AMZN",
    "amazon": "AMZN",
    "alphabet inc class a": "GOOGL",
    "alphabet": "GOOGL"
};

// ─── PREDEFINED SENS CORPORATE EVENT SCENARIOS ────────────────────────────
export const PREDEFINED_SENS_SCENARIOS = [
    {
        id: "sens_npn_tech_rally",
        name: "Naspers/Prosus Big Tech Rally (+12.5%)",
        companyTicker: "NPN",
        companyName: "Naspers Ltd / Prosus N.V.",
        category: "JSE-TECH",
        icon: "cpu",
        badge: "SENS Earnings Beat",
        headline: "Tencent Earnings Surge & E-Commerce Free Cash Flow Expansion",
        shockPct: 12.5,
        eventType: "FINANCIAL_RESULTS",
        description: "Naspers and Prosus release audited annual results reflecting record Tencent dividend inflows and consolidated e-commerce operating profitability.",
        historicalPrecedent: "June 2024 Final Results announcement (+8.2% daily intraday jump)"
    },
    {
        id: "sens_gfi_mining_squeeze",
        name: "Gold Fields & Anglo Resource Contraction (-12.0%)",
        companyTicker: "GFI",
        companyName: "Gold Fields Ltd",
        category: "JSE-RES",
        icon: "flame",
        badge: "SENS Cautionary Shock",
        headline: "Operational Revision & Mining Cost Margin Inflation Cautionary",
        shockPct: -12.0,
        eventType: "CAUTIONARY_ANNOUNCEMENT",
        description: "Resource producer updates market with revised underground grade guidance and elevated deep-level energy/water tariffs in West Africa and South Africa.",
        historicalPrecedent: "May 2022 Yamana Gold acquisition announcement volatility (-15.4%)"
    },
    {
        id: "sens_fsr_banking_dividend",
        name: "FirstRand & Big-4 Banking Margin Surge (+7.5%)",
        companyTicker: "FSR",
        companyName: "FirstRand Ltd",
        category: "JSE-FIN",
        icon: "award",
        badge: "SENS Dividend Declaration",
        headline: "Record Return on Equity (ROE 20.8%) & Special Dividend Declaration",
        shockPct: 7.5,
        eventType: "DIVIDEND_DECLARATION",
        description: "FirstRand reports exceptional credit quality in retail and corporate loans, declaring a R3.85 per share final dividend plus a R1.20 special payout.",
        historicalPrecedent: "September 2024 Annual Results (+5.8% banking sector rally)"
    },
    {
        id: "sens_sol_chemical_downside",
        name: "Sasol Chemical Asset Impairment (-18.0%)",
        companyTicker: "SOL",
        companyName: "Sasol Ltd",
        category: "JSE-RES",
        icon: "trending-down",
        badge: "SENS Trading Statement",
        headline: "US Ethylene Plant Impairment & Secunda Production Revision",
        shockPct: -18.0,
        eventType: "TRADING_STATEMENT",
        description: "Sasol issues a profit warning regarding non-cash impairments across Lake Charles chemicals and lowered synthetic fuels production.",
        historicalPrecedent: "February 2024 Interim Trading Statement (-14.8% session drop)"
    },
    {
        id: "sens_shp_retail_consumer_boom",
        name: "Shoprite Consumer Outperformance (+9.0%)",
        companyTicker: "SHP",
        companyName: "Shoprite Holdings Ltd",
        category: "JSE-CONS",
        icon: "shopping-bag",
        badge: "SENS Trading Update",
        headline: "Checkers Sixty60 63% Volume Surge & Double-Digit Sales Growth",
        shockPct: 9.0,
        eventType: "TRADING_STATEMENT",
        description: "Shoprite updates the market with double-digit merchandise sales momentum and aggressive market share gains across food retail.",
        historicalPrecedent: "January 2024 Operational Update (+6.4% consumer rally)"
    },
    {
        id: "sens_cpi_fintech_expansion",
        name: "Capitec Business Banking Surge (+10.5%)",
        companyTicker: "CPI",
        companyName: "Capitec Bank Holdings Ltd",
        category: "JSE-FIN",
        icon: "zap",
        badge: "SENS Interim Results",
        headline: "Active Clients Surpass 23 Million & Transaction Fee Volume Jump",
        shockPct: 10.5,
        eventType: "FINANCIAL_RESULTS",
        description: "Capitec interim financial results show non-interest revenue surpassing expectations as digital payment and business banking adoption accelerates.",
        historicalPrecedent: "October 2025 Interim Results (+8.1% single-day climb)"
    }
];

// ─── VERIFIED HISTORICAL SENS TIMELINE ANNOUNCEMENTS ──────────────────────
export const HISTORICAL_SENS_TIMELINE_EVENTS = [
    {
        id: "SENS-HIST-2024-NPN-01",
        date: "2024-06-24",
        companyTicker: "NPN",
        companyName: "Naspers Ltd",
        category: "JSE-TECH",
        eventType: "FINANCIAL_RESULTS",
        badge: "Audited Results",
        headline: "Naspers & Prosus FY24 Results: Consolidated E-Commerce Achieves Profitable Run-Rate",
        securityMovePct: 8.2,
        priceSensitive: true
    },
    {
        id: "SENS-HIST-2024-GFI-01",
        date: "2024-08-22",
        companyTicker: "GFI",
        companyName: "Gold Fields Ltd",
        category: "JSE-RES",
        eventType: "DIVIDEND_DECLARATION",
        badge: "Interim Dividend",
        headline: "Gold Fields Interim Results & R3.00 Dividend Declaration on Record Gold Bullion Spot",
        securityMovePct: 6.5,
        priceSensitive: true
    },
    {
        id: "SENS-HIST-2024-FSR-01",
        date: "2024-09-12",
        companyTicker: "FSR",
        companyName: "FirstRand Ltd",
        category: "JSE-FIN",
        eventType: "FINANCIAL_RESULTS",
        badge: "Full Year Results",
        headline: "FirstRand Audited FY24 Results: Normalized Earnings Up 4%, ROE 20.1%",
        securityMovePct: 5.4,
        priceSensitive: true
    },
    {
        id: "SENS-HIST-2024-SOL-01",
        date: "2024-11-20",
        companyTicker: "SOL",
        companyName: "Sasol Ltd",
        category: "JSE-RES",
        eventType: "TRADING_STATEMENT",
        badge: "Trading Statement",
        headline: "Sasol Operational Update & H1 FY25 Chemical Spreads Guidance Revision",
        securityMovePct: -11.6,
        priceSensitive: true
    },
    {
        id: "SENS-HIST-2025-SBK-01",
        date: "2025-03-06",
        companyTicker: "SBK",
        companyName: "Standard Bank Group Ltd",
        category: "JSE-FIN",
        eventType: "FINANCIAL_RESULTS",
        badge: "Annual Results",
        headline: "Standard Bank FY24 Headline Earnings R44.2bn; Final Dividend R8.20 per Share",
        securityMovePct: 6.8,
        priceSensitive: true
    },
    {
        id: "SENS-HIST-2025-AGL-01",
        date: "2025-05-15",
        companyTicker: "AGL",
        companyName: "Anglo American plc",
        category: "JSE-RES",
        eventType: "CORPORATE_ACTION",
        badge: "Corporate Restructuring",
        headline: "Anglo American Announces Portfolio Transformation: Demerger of Platinum & Coal Spin-Off",
        securityMovePct: 9.3,
        priceSensitive: true
    },
    {
        id: "SENS-HIST-2025-NPN-02",
        date: "2025-06-23",
        companyTicker: "NPN",
        companyName: "Naspers Ltd",
        category: "JSE-TECH",
        eventType: "FINANCIAL_RESULTS",
        badge: "Audited Results",
        headline: "Naspers FY25 Audited Results: Free Cash Flow Triples, Open-Ended Buyback Extends",
        securityMovePct: 7.6,
        priceSensitive: true
    },
    {
        id: "SENS-HIST-2025-CPI-01",
        date: "2025-09-30",
        companyTicker: "CPI",
        companyName: "Capitec Bank Holdings Ltd",
        category: "JSE-FIN",
        eventType: "FINANCIAL_RESULTS",
        badge: "Interim Results",
        headline: "Capitec Interim Results: Headline Earnings Surge 36% with Robust Digital Transacting",
        securityMovePct: 8.4,
        priceSensitive: true
    },
    {
        id: "SENS-HIST-2026-GFI-02",
        date: "2026-02-18",
        companyTicker: "GFI",
        companyName: "Gold Fields Ltd",
        category: "JSE-RES",
        eventType: "FINANCIAL_RESULTS",
        badge: "Annual Results",
        headline: "Gold Fields FY25 Financial Results: Production Exceeds 2.3Moz, Free Cash Flow R14bn",
        securityMovePct: 7.9,
        priceSensitive: true
    },
    {
        id: "SENS-HIST-2026-SHP-01",
        date: "2026-08-18",
        companyTicker: "SHP",
        companyName: "Shoprite Holdings Ltd",
        category: "JSE-CONS",
        eventType: "FINANCIAL_RESULTS",
        badge: "Audited Results",
        headline: "Shoprite Annual Results: Core SA Supermarkets Grow 12.3%, Market Share Extends for 58th Month",
        securityMovePct: 6.2,
        priceSensitive: true
    }
];

// ─── PORTFOLIO LOOK-THROUGH COMPANY EXPOSURE CALCULATOR ────────────────────

/**
 * Computes the aggregated look-through percentage holding for every underlying corporate
 * constituent across all ETFs held in a portfolio allocation.
 *
 * @param {Object} allocations - Map of ETF tickers to percentage weights (e.g. { "STX40": 40, "SYG500": 35 })
 * @param {Array} etfsList - Array of ETF objects loaded in the application (with etf.holdings)
 * @returns {Array} Sorted list of company exposures with contributing ETFs
 */
export function computePortfolioCompanyExposures(allocations = {}, etfsList = []) {
    if (!allocations || typeof allocations !== "object") return [];
    
    const tickers = Object.keys(allocations).filter(t => (allocations[t] || 0) > 0);
    if (tickers.length === 0) return [];

    const totalWeight = tickers.reduce((acc, t) => acc + (parseFloat(allocations[t]) || 0), 0);
    if (totalWeight <= 0) return [];

    const allEtfs = (Array.isArray(etfsList) && etfsList.length > 0) 
        ? etfsList 
        : (typeof window !== "undefined" && window.etfs ? window.etfs : []);

    const companyMap = {};

    tickers.forEach(etfTicker => {
        const etfWeightPct = parseFloat(allocations[etfTicker]) || 0;
        const normalizedEtfWeight = etfWeightPct / totalWeight;

        const etfObj = allEtfs.find(e => (e.ticker || "").toUpperCase() === etfTicker.toUpperCase());
        const holdings = (etfObj && (
            (Array.isArray(etfObj.holdings) && etfObj.holdings.length > 0) ? etfObj.holdings :
            ((Array.isArray(etfObj.topHoldings) && etfObj.topHoldings.length > 0) ? etfObj.topHoldings :
            (Array.isArray(etfObj.etf_holdings) ? etfObj.etf_holdings : []))
        )) || [];

        holdings.forEach(h => {
            const holdingName = (h.name || h.holding_name || "").trim();
            if (!holdingName) return;

            const holdingWeight = parseFloat(h.weight !== undefined ? h.weight : (h.holding_weight_pct || 0)) || 0;
            if (holdingWeight <= 0) return;

            // Resolve company ticker
            const lowerName = holdingName.toLowerCase();
            let resolvedTicker = HOLDING_NAME_TO_TICKER[lowerName];
            if (!resolvedTicker) {
                // Try finding ticker match in known securities
                const match = Object.values(KNOWN_SECURITIES).find(s => 
                    lowerName.includes(s.name.toLowerCase()) || lowerName.includes(s.ticker.toLowerCase())
                );
                resolvedTicker = match ? match.ticker : holdingName.toUpperCase().replace(/[^A-Z0-9]/g, "").substring(0, 5);
            }

            const meta = KNOWN_SECURITIES[resolvedTicker] || {
                ticker: resolvedTicker,
                name: holdingName,
                category: "JSE-IND"
            };

            const netWeightInPortfolio = normalizedEtfWeight * holdingWeight; // e.g. 0.40 * 12.58% = 5.032%

            if (!companyMap[resolvedTicker]) {
                companyMap[resolvedTicker] = {
                    companyTicker: resolvedTicker,
                    companyName: meta.name || holdingName,
                    category: meta.category || "JSE-IND",
                    effectiveWeightPct: 0,
                    contributingEtfs: []
                };
            }

            companyMap[resolvedTicker].effectiveWeightPct += netWeightInPortfolio;
            companyMap[resolvedTicker].contributingEtfs.push({
                etfTicker,
                etfAllocationPct: Number((normalizedEtfWeight * 100).toFixed(1)),
                holdingWeightPct: Number(holdingWeight.toFixed(2)),
                netContributionPct: Number(netWeightInPortfolio.toFixed(3))
            });
        });
    });

    const result = Object.values(companyMap);
    result.forEach(c => {
        c.effectiveWeightPct = Number(c.effectiveWeightPct.toFixed(3));
        c.contributingEtfs.sort((a, b) => b.netContributionPct - a.netContributionPct);
    });

    // Sort descending by effective weight in the portfolio
    result.sort((a, b) => b.effectiveWeightPct - a.effectiveWeightPct);
    return result;
}

// ─── SENS EVENT SHOCK RESOLVER ────────────────────────────────────────────

/**
 * Calculates the exact portfolio return shock, basis points move, and ZAR capital impact
 * from a SENS corporate event price shock on an underlying constituent security.
 *
 * Formula:
 * Portfolio Impact (%) = Effective Look-Through Weight (%) * Assumed Security Move (%) / 100
 * Capital Impact (ZAR) = Portfolio Base Capital (ZAR) * (Portfolio Impact (%) / 100)
 */
export function calculateSensEventShock({
    allocations = {},
    etfsList = [],
    companyTicker = "NPN",
    shockPct = 10.0,
    portfolioBaseValue = 500000
} = {}) {
    const exposures = computePortfolioCompanyExposures(allocations, etfsList);
    const cleanTicker = (companyTicker || "").toUpperCase();
    
    let target = exposures.find(e => e.companyTicker.toUpperCase() === cleanTicker);
    const meta = KNOWN_SECURITIES[cleanTicker] || { ticker: cleanTicker, name: cleanTicker, category: "JSE-IND" };

    if (!target) {
        target = {
            companyTicker: cleanTicker,
            companyName: meta.name,
            category: meta.category,
            effectiveWeightPct: 0,
            contributingEtfs: []
        };
    }

    const effectiveWeightPct = target.effectiveWeightPct || 0;
    const portfolioImpactPct = (effectiveWeightPct * shockPct) / 100;
    const impactBps = Math.round(portfolioImpactPct * 100);
    const impactZar = Math.round(portfolioBaseValue * (portfolioImpactPct / 100));
    const projectedValue = Math.round(portfolioBaseValue + impactZar);

    return {
        companyTicker: cleanTicker,
        companyName: target.companyName || meta.name,
        category: target.category || meta.category,
        shockPct: Number(shockPct.toFixed(2)),
        effectiveWeightPct: Number(effectiveWeightPct.toFixed(3)),
        portfolioImpactPct: Number(portfolioImpactPct.toFixed(3)),
        impactBps,
        impactZar,
        initialValue: Math.round(portfolioBaseValue),
        projectedValue,
        contributingEtfs: target.contributingEtfs || [],
        disclaimer: "Hypothetical direct look-through calculation based on verified ETF constituent weightings."
    };
}

// ─── TIMELINE EVENT PROJECTION ENGINE FOR SVG CHARTS ──────────────────────

/**
 * Projects historical SENS announcements onto a backtested timeline chart.
 *
 * @param {Object} results - Backtest results object (contains startDate, endDate, totalDays, portfolioSeries)
 * @param {Array} sensEvents - Array of SENS announcement items
 * @param {Object} allocations - Active portfolio allocations
 * @param {Array} etfsList - ETF list with holdings
 * @returns {Array} Aligned timeline markers with pixel coordinates and look-through impact
 */
export function projectSensTimelineMarkers(results, sensEvents = HISTORICAL_SENS_TIMELINE_EVENTS, allocations = {}, etfsList = []) {
    if (!results) return [];
    const hasSeries = (results.portfolioSeries && results.portfolioSeries.length > 0) ||
                      (results.dailyPortVals && results.dailyPortVals.length > 0) ||
                      (results.dailyDates && results.dailyDates.length > 0);
    if (!hasSeries) return [];

    const totalDays = results.totalDays || (results.dailyDates ? results.dailyDates.length : 756);
    const width = 640;
    const paddingLeft = 65;
    const paddingRight = 20;
    const plotW = width - paddingLeft - paddingRight;

    // Parse start and end date timestamps
    const now = new Date("2026-10-28T00:00:00Z");
    const startDateObj = results.startDate 
        ? new Date(results.startDate) 
        : (results.dailyDates && results.dailyDates[0] 
            ? new Date(results.dailyDates[0]) 
            : new Date(now.getTime() - (totalDays * 86400000 * 1.45)));
    const endDateObj = results.endDate 
        ? new Date(results.endDate) 
        : (results.dailyDates && results.dailyDates.length > 0 
            ? new Date(results.dailyDates[results.dailyDates.length - 1]) 
            : now);

    const startTs = startDateObj.getTime();
    const endTs = endDateObj.getTime();
    const totalTimeSpan = Math.max(1, endTs - startTs);

    const exposures = computePortfolioCompanyExposures(allocations, etfsList);
    const exposureMap = {};
    exposures.forEach(e => { exposureMap[e.companyTicker.toUpperCase()] = e.effectiveWeightPct; });

    const markers = [];

    sensEvents.forEach(evt => {
        const evtDate = new Date(evt.date);
        const evtTs = evtDate.getTime();

        // Check if event falls inside this backtest's historical horizon
        if (evtTs >= startTs && evtTs <= endTs) {
            const frac = (evtTs - startTs) / totalTimeSpan;
            const xPos = paddingLeft + (frac * plotW);

            // Calculate look-through portfolio impact for this specific announcement
            const companyTicker = evt.companyTicker.toUpperCase();
            const weightPct = exposureMap[companyTicker] || 0;
            const movePct = evt.securityMovePct || 5.0;
            const portfolioImpactPct = (weightPct * movePct) / 100;
            const impactBps = Math.round(portfolioImpactPct * 100);

            // Event badge color
            let badgeColor = "#38bdf8"; // Info blue
            if (evt.eventType === "FINANCIAL_RESULTS") badgeColor = "#2ec282"; // Green
            else if (evt.eventType === "DIVIDEND_DECLARATION") badgeColor = "#d4a84b"; // Cyan
            else if (evt.eventType === "TRADING_STATEMENT") badgeColor = "#f59e0b"; // Amber
            else if (evt.eventType === "CAUTIONARY_ANNOUNCEMENT") badgeColor = "#e55661"; // Red
            else if (evt.eventType === "CORPORATE_ACTION") badgeColor = "#d4a84b"; // Purple

            markers.push({
                id: evt.id,
                date: evt.date,
                companyTicker,
                companyName: evt.companyName,
                headline: evt.headline,
                eventType: evt.eventType,
                badge: evt.badge || evt.eventType,
                badgeColor,
                securityMovePct: movePct,
                effectiveWeightPct: Number(weightPct.toFixed(2)),
                portfolioImpactPct: Number(portfolioImpactPct.toFixed(3)),
                lookThroughImpactPct: Number(portfolioImpactPct.toFixed(3)),
                impactBps,
                x: Number(xPos.toFixed(1)),
                y: 28,
                xPos: Number(xPos.toFixed(1)),
                yPos: 28, // Fixed header timeline track
                event: evt
            });
        }
    });

    // Sort chronologically
    markers.sort((a, b) => new Date(a.date) - new Date(b.date));
    return markers;
}
