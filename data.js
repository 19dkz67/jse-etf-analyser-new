// JSE ETFs Database - 50 exchange traded funds across sectors
// Seedable pseudo-random generator is used to generate realistic deterministic daily pricing for backtesting

const etfs = [
    // --- SA EQUITIES (15 ETFs) ---
    {
        ticker: "STX40",
        name: "Satrix 40 ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.10,
        yield: 3.4,
        inception: "2000-11-27",
        startPrice: 68.50,
        description: "Tracks the FTSE/JSE Top 40 Index, representing the largest 40 companies by market capitalisation listed on the JSE. A cornerstone of local equity portfolios."
    },
    {
        ticker: "FNBT40",
        name: "FNB Top 40 ETF",
        issuer: "FNB",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.15,
        yield: 3.5,
        inception: "2008-11-01",
        startPrice: 67.80,
        description: "A low-cost ETF tracking the JSE Top 40 Index. Reinvests or pays out distributions quarterly, managed by Ashburton/FNB."
    },
    {
        ticker: "ETFT40",
        name: "1nvest Top 40 ETF",
        issuer: "1nvest",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.26,
        yield: 3.3,
        inception: "2010-10-18",
        startPrice: 68.00,
        description: "Tracks the FTSE/JSE Top 40 Index. Designed to provide institutional and retail investors with simple, direct Top 40 exposure."
    },
    {
        ticker: "STXSWX",
        name: "Satrix SWIX Top 40 ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.15,
        yield: 3.1,
        inception: "2016-05-24",
        startPrice: 14.20,
        description: "Tracks the Shareholder Weighted Top 40 Index (SWIX), which adjusts company weights based on shareholdings on the South African register, reducing foreign resources exposure."
    },
    {
        ticker: "CTOP50",
        name: "10X Top 50 ETF",
        issuer: "10X",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.20,
        yield: 3.6,
        inception: "2016-05-13",
        startPrice: 28.50,
        description: "Tracks the FTSE/JSE Top 50 Index. Formerly CoreShares Top 50, it offers broader coverage of the South African equity market by holding the largest 50 shares."
    },
    {
        ticker: "SYGT40",
        name: "Sygnia Itrix Top 40 ETF",
        issuer: "Sygnia",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.19,
        yield: 3.3,
        inception: "2017-10-30",
        startPrice: 15.60,
        description: "Tracks the JSE Top 40 Index. Provides liquid and low-cost exposure to blue-chip South African corporates."
    },
    {
        ticker: "SYGSWX",
        name: "Sygnia Itrix SWIX 40 ETF",
        issuer: "Sygnia",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.15,
        yield: 3.2,
        inception: "2017-10-30",
        startPrice: 13.90,
        description: "Tracks the FTSE/JSE SWIX 40 index, lowering resources concentration and increasing financial/industrial weights relative to Top 40."
    },
    {
        ticker: "STXIND",
        name: "Satrix Capped INDI ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "High",
        ter: 0.43,
        yield: 1.8,
        inception: "2002-11-08",
        startPrice: 98.40,
        description: "Tracks the FTSE/JSE Capped Industrial 25 Index. Highly concentrated in South Africa's industrial, tech, and retail giants (e.g., Naspers, Richemont)."
    },
    {
        ticker: "STXFIN",
        name: "Satrix Capped FINI ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "High",
        ter: 0.43,
        yield: 4.8,
        inception: "2002-11-08",
        startPrice: 19.30,
        description: "Tracks the FTSE/JSE Capped Financial 15 Index. Features exposure to SA's major banking, insurance, and investment firms (Standard Bank, FirstRand, Sanlam)."
    },
    {
        ticker: "STXRES",
        name: "Satrix Capped RESI ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "High",
        ter: 0.43,
        yield: 4.2,
        inception: "2002-11-08",
        startPrice: 48.70,
        description: "Tracks the FTSE/JSE Capped Resources 10 Index. Volatile exposure to SA's mining, oil, and basic materials industries (Anglo American, BHP, Gold Fields)."
    },
    {
        ticker: "STXDIV",
        name: "Satrix Dividend Plus ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.41,
        yield: 6.8,
        inception: "2007-08-31",
        startPrice: 3.20,
        description: "Invests in 30 JSE-listed companies selected based on their high anticipated dividend yields. Designed as a yield maximiser."
    },
    {
        ticker: "FNBMID",
        name: "FNB Mid Cap ETF",
        issuer: "FNB",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.45,
        yield: 3.8,
        inception: "2012-08-15",
        startPrice: 7.90,
        description: "Tracks the JSE Mid Cap Index (shares ranked 41 to 100). Captures medium-sized South African enterprises with high domestic economic sensitivity."
    },
    {
        ticker: "STXQUA",
        name: "Satrix Quality SA ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.40,
        yield: 3.9,
        inception: "2017-09-22",
        startPrice: 8.50,
        description: "Tracks an index of SA companies scored on 'quality' metrics: high return on equity, stable earnings growth, and low financial leverage."
    },
    {
        ticker: "STXMOM",
        name: "Satrix Momentum ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "High",
        ter: 0.40,
        yield: 2.7,
        inception: "2018-11-13",
        startPrice: 11.20,
        description: "Invests in JSE companies exhibiting strong positive price momentum over the medium term, capturing strong prevailing trends."
    },
    {
        ticker: "STXESG",
        name: "Satrix MSCI EM ESG Enhanced",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.40,
        yield: 2.8,
        inception: "2020-09-08",
        startPrice: 18.50,
        description: "Tracks JSE listed companies with enhanced environmental, social, and governance (ESG) profiles while filtering out heavy carbon and controversial weapon sectors."
    },

    // --- GLOBAL EQUITIES (16 ETFs) ---
    {
        ticker: "STXWDM",
        name: "Satrix MSCI World Feeder ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.35,
        yield: 1.4,
        inception: "2017-07-25",
        startPrice: 92.40,
        description: "Feeder fund tracking the MSCI World Index. Offers broad-based global exposure to developed market giants (USA, Japan, Europe, UK)."
    },
    {
        ticker: "FNBWDM",
        name: "FNB MSCI World ETF",
        issuer: "FNB",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.38,
        yield: 1.5,
        inception: "2018-05-18",
        startPrice: 91.80,
        description: "A liquid feeder ETF tracking the MSCI World Index. Hedged against Rand weakness, presenting direct exposure to major international blue-chips."
    },
    {
        ticker: "SYGWD",
        name: "Sygnia Itrix MSCI World ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.43,
        yield: 1.3,
        inception: "2008-04-01",
        startPrice: 93.10,
        description: "One of SA's oldest global equity ETFs, tracking the MSCI World Index. Direct global capital growth mechanism."
    },
    {
        ticker: "SYG500",
        name: "Sygnia Itrix S&P 500 ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.20,
        yield: 1.1,
        inception: "2017-10-30",
        startPrice: 58.50,
        description: "Invests directly in the 500 largest US companies listed on the S&P 500 index. Highly liquid, representing broad US corporate strength."
    },
    {
        ticker: "STX500",
        name: "Satrix S&P 500 Feeder ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.25,
        yield: 1.2,
        inception: "2017-07-25",
        startPrice: 58.10,
        description: "A JSE-listed feeder fund investing directly into the S&P 500 ETF. Simple ZAR gateway to the United States economy."
    },
    {
        ticker: "ETF500",
        name: "1nvest S&P 500 ETF",
        issuer: "1nvest",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.28,
        yield: 1.1,
        inception: "2018-03-01",
        startPrice: 57.90,
        description: "1nvest's feeder structure for tracking the S&P 500 Index. Offers Rand-denominated US large-cap exposure."
    },
    {
        ticker: "GLOBAL",
        name: "10X Total World Stock ETF",
        issuer: "10X",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.29,
        yield: 1.8,
        inception: "2018-05-17",
        startPrice: 16.50,
        description: "Formerly CoreShares Total World Stock ETF. Tracks the FTSE Global All Cap Index, spanning over 9,000 large, mid, and small-cap stocks across 49 countries."
    },
    {
        ticker: "SYG4IR",
        name: "Sygnia Itrix 4IR Global ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.57,
        yield: 0.5,
        inception: "2016-12-06",
        startPrice: 42.40,
        description: "Tracks the Kensho New Economies Composite Index. Focuses on disruptive technology sectors: AI, robotics, genomics, clean energy, space exploration, and 3D printing."
    },
    {
        ticker: "SYGUS",
        name: "Sygnia Itrix MSCI USA ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.40,
        yield: 1.1,
        inception: "2008-04-01",
        startPrice: 112.50,
        description: "Feeder fund tracking the MSCI USA Index. Spans over 600 large and mid-cap companies in the US equity markets."
    },
    {
        ticker: "SYGEU",
        name: "Sygnia Itrix Euro Stoxx 50 ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.48,
        yield: 2.9,
        inception: "2008-04-01",
        startPrice: 84.50,
        description: "Tracks the Euro Stoxx 50 Index, capturing the performance of Europe's top 50 blue-chip companies across the Eurozone."
    },
    {
        ticker: "SYGJP",
        name: "Sygnia Itrix MSCI Japan ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.48,
        yield: 1.9,
        inception: "2008-04-01",
        startPrice: 19.50,
        description: "Tracks the MSCI Japan Index, providing direct exposure to Japan's premier automotive, industrial, and technology corporations."
    },
    {
        ticker: "SYGUK",
        name: "Sygnia Itrix FTSE 100 ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.48,
        yield: 3.6,
        inception: "2008-04-01",
        startPrice: 182.20,
        description: "Tracks the FTSE 100 Index. Offers exposure to the 100 largest blue-chip entities listed on the London Stock Exchange."
    },
    {
        ticker: "SYGEM",
        name: "Sygnia Itrix MSCI EM ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.45,
        yield: 2.1,
        inception: "2019-05-30",
        startPrice: 17.80,
        description: "Tracks the MSCI Emerging Markets Index. Captures emerging economies (China, Taiwan, India, Brazil, etc.) for high-beta growth potential."
    },
    {
        ticker: "STXCHN",
        name: "Satrix MSCI China Feeder ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.55,
        yield: 1.6,
        inception: "2020-07-22",
        startPrice: 42.10,
        description: "Tracks the MSCI China Index, supplying exposure to China's leading companies including Tencent, Alibaba, and BYD. Subject to high volatility."
    },
    {
        ticker: "STXINDY",
        name: "Satrix MSCI India Feeder ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.55,
        yield: 0.2,
        inception: "2022-02-28",
        startPrice: 32.50,
        description: "Tracks the MSCI India Index. Delivers exposure to the fastest-growing major emerging market economy, heavily weighted in conglomerates and IT services."
    },
    {
        ticker: "SYGH",
        name: "Sygnia Itrix Solactive Healthcare ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.50,
        yield: 1.2,
        inception: "2020-10-22",
        startPrice: 12.30,
        description: "Tracks the Solactive Developed Markets Healthcare 150 Index, gathering global pharmaceuticals, biotechnology, and medical device giants."
    },

    // --- PROPERTY / LISTED PROPERTY (4 ETFs) ---
    {
        ticker: "STXPRO",
        name: "Satrix Property ETF",
        issuer: "Satrix",
        assetClass: "Real Estate",
        risk: "High",
        ter: 0.29,
        yield: 7.9,
        inception: "2017-09-22",
        startPrice: 11.40,
        description: "Tracks the S&P South Africa Composite Property Capped Index, supplying high dividend yield from commercial, retail, and industrial REITs listed on the JSE."
    },
    {
        ticker: "SYGP",
        name: "Sygnia Itrix Global Property ETF",
        issuer: "Sygnia",
        assetClass: "Real Estate",
        risk: "Medium",
        ter: 0.43,
        yield: 3.2,
        inception: "2017-10-30",
        startPrice: 31.80,
        description: "Tracks the S&P Global Property 40 Index, representing a basket of 40 of the largest and most liquid global real estate corporations."
    },
    {
        ticker: "ONEPRI",
        name: "1nvest SA Property ETF",
        issuer: "1nvest",
        assetClass: "Real Estate",
        risk: "High",
        ter: 0.25,
        yield: 8.1,
        inception: "2013-10-14",
        startPrice: 22.40,
        description: "Formerly CoreShares Property SAPY ETF. Tracks the FTSE/JSE SA Listed Property Index. Concentrated JSE REIT income yield mechanism."
    },
    {
        ticker: "CSPROP",
        name: "10X SA Property Income ETF",
        issuer: "10X",
        assetClass: "Real Estate",
        risk: "High",
        ter: 0.35,
        yield: 8.4,
        inception: "2019-10-30",
        startPrice: 9.80,
        description: "Tracks the Capped Property Co-Weight Index. Specifically targets JSE property shares selected for consistent distribution yields."
    },

    // --- FIXED INCOME / BONDS (9 ETFs) ---
    {
        ticker: "ETFBND",
        name: "1nvest SA Bond ETF",
        issuer: "1nvest",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 9.4,
        inception: "2012-03-01",
        startPrice: 87.20,
        description: "Tracks the FTSE/JSE All Bond Index (ALBI), representing highly liquid sovereign bonds issued by the Republic of South Africa."
    },
    {
        ticker: "STXGOV",
        name: "Satrix SA Bond ETF",
        issuer: "Satrix",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 9.2,
        inception: "2020-02-28",
        startPrice: 86.80,
        description: "Invests in South African government bonds. Tracks the S&P South Africa Sovereign Bond 1+ Year Index for high-income yield."
    },
    {
        ticker: "STGVI",
        name: "Satrix GOVI ETF",
        issuer: "Satrix",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.20,
        yield: 9.5,
        inception: "2012-08-31",
        startPrice: 85.50,
        description: "Tracks the South African Government Bond Index (GOVI). Pays out distributions quarterly, highly safe sovereign backing."
    },
    {
        ticker: "STXILB",
        name: "Satrix Inflation-Linked Bond ETF",
        issuer: "Satrix",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 5.1,
        inception: "2019-09-08",
        startPrice: 62.40,
        description: "Tracks the FTSE/JSE Inflation-Linked Government Bond Index. Principal values and coupon distributions are adjusted for CPI, hedging inflation."
    },
    {
        ticker: "ETFGGB",
        name: "1nvest Global Government Bond ETF",
        issuer: "1nvest",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.35,
        yield: 2.8,
        inception: "2018-03-01",
        startPrice: 82.30,
        description: "Tracks the FTSE World Government Bond Index (WGBI) in ZAR. Offers sovereign debt exposure across major developed economies, acting as a Rand hedge."
    },
    {
        ticker: "FNBWGB",
        name: "FNB World Government Bond ETF",
        issuer: "FNB",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.39,
        yield: 2.7,
        inception: "2018-05-18",
        startPrice: 81.90,
        description: "Feeder ETF tracking the FTSE World Government Bond Index. Balanced debt safety across USA, Europe, Japan, UK."
    },
    {
        ticker: "NFILBI",
        name: "NewFunds Inflation-Linked Bond ETF",
        issuer: "NewFunds",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.28,
        yield: 4.9,
        inception: "2012-01-26",
        startPrice: 19.50,
        description: "Tracks the South African Government Inflation-Linked Bond Index, delivering direct capital security against domestic currency inflation."
    },
    {
        ticker: "TRACI",
        name: "10X SA Cash ETF (TRACI)",
        issuer: "10X",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.12,
        yield: 8.2,
        inception: "2015-11-20",
        startPrice: 10.40,
        description: "Tracks the Three-Month Asset Class Short-Term Interest Rate Index (TRACI). Offers cash-like yields and near-zero volatility, compounding steadily."
    },
    {
        ticker: "ETFUSD",
        name: "1nvest US Short-Treasury Bond ETF",
        issuer: "1nvest",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.30,
        yield: 4.8,
        inception: "2020-02-28",
        startPrice: 17.50,
        description: "Feeder fund tracking the ICE US Treasury Short Bond Index. Provides ultra-short US Treasury exposure, functioning primarily as a safe liquid Rand-hedge."
    },

    // --- PHYSICAL COMMODITIES (6 ETFs) ---
    {
        ticker: "GLD",
        name: "NewGold ETF",
        issuer: "Absa",
        assetClass: "Commodities",
        risk: "Medium",
        ter: 0.40,
        yield: 0.0,
        inception: "2004-11-03",
        startPrice: 382.40,
        description: "The largest and most liquid ETF in SA. Physically backed by institutional gold bullion stored in secure vaults. Acts as the ultimate hedge against market panic."
    },
    {
        ticker: "ETFGLD",
        name: "1nvest Gold ETF",
        issuer: "1nvest",
        assetClass: "Commodities",
        risk: "Medium",
        ter: 0.35,
        yield: 0.0,
        inception: "2010-04-20",
        startPrice: 379.80,
        description: "1nvest's physically-backed gold security. Simple and highly liquid mechanism to trade gold bullion prices in South African Rands."
    },
    {
        ticker: "PLT",
        name: "NewPlat ETF",
        issuer: "Absa",
        assetClass: "Commodities",
        risk: "High",
        ter: 0.40,
        yield: 0.0,
        inception: "2013-04-26",
        startPrice: 176.50,
        description: "Physically backed by platinum bullion. Tied heavily to global industrial, jewellery, and hydrogen cell catalytic converter demands."
    },
    {
        ticker: "ETFPLT",
        name: "1nvest Platinum ETF",
        issuer: "1nvest",
        assetClass: "Commodities",
        risk: "High",
        ter: 0.35,
        yield: 0.0,
        inception: "2014-01-28",
        startPrice: 175.10,
        description: "Provides liquid ownership of physically-held platinum bullion. Highly responsive to mining labor events and global auto demands."
    },
    {
        ticker: "PLD",
        name: "NewPall ETF",
        issuer: "Absa",
        assetClass: "Commodities",
        risk: "High",
        ter: 0.40,
        yield: 0.0,
        inception: "2014-03-27",
        startPrice: 185.30,
        description: "Physically backed by palladium bullion. High volatility resource, primarily correlated with exhaust emission scrubbing tech in hybrid petrol vehicles."
    },
    {
        ticker: "ETFPLD",
        name: "1nvest Palladium ETF",
        issuer: "1nvest",
        assetClass: "Commodities",
        risk: "High",
        ter: 0.35,
        yield: 0.0,
        inception: "2014-03-27",
        startPrice: 184.20,
        description: "1nvest's liquid, physically-backed palladium vehicle. Ideal for active commodities traders tracking industrial automotive trends."
    },
    // --- ADDED GLOBAL EQUITIES (6 ETFs) ---
    {
        ticker: "STXNDQ",
        name: "Satrix Nasdaq 100 Feeder ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.48,
        yield: 0.0,
        inception: "2018-09-25",
        startPrice: 110.00,
        description: "Tracks the Nasdaq 100 Index, representing the 100 largest non-financial US companies. Highly focused on technology and growth giants."
    },
    {
        ticker: "SYGNDQ",
        name: "Sygnia Itrix Nasdaq 100 ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.30,
        yield: 0.0,
        inception: "2021-04-20",
        startPrice: 112.50,
        description: "A low-cost vehicle tracking the Nasdaq 100 Index, providing ZAR investors with tech-heavy US equity exposure."
    },
    {
        ticker: "GLODIV",
        name: "10X S&P Global Div Aristocrats ETF",
        issuer: "10X",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.35,
        yield: 4.1,
        inception: "2018-02-22",
        startPrice: 22.80,
        description: "Tracks S&P Global Dividend Aristocrats Index, focusing on global companies that have maintained or increased dividends for at least 10 consecutive years."
    },
    {
        ticker: "ETFWLD",
        name: "1nvest MSCI World Feeder ETF",
        issuer: "1nvest",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.30,
        yield: 1.4,
        inception: "2018-03-14",
        startPrice: 92.00,
        description: "Tracks the MSCI World Index in ZAR. Broad developed market equity exposure managed by 1nvest/Stanlib."
    },
    {
        ticker: "ETF5IT",
        name: "1nvest S&P 500 Info Tech ETF",
        issuer: "1nvest",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.35,
        yield: 0.4,
        inception: "2022-03-01",
        startPrice: 28.50,
        description: "Tracks the S&P 500 Information Technology Index, offering concentrated exposure to US tech titans like Microsoft, Apple, and Nvidia."
    },
    {
        ticker: "STXNDM",
        name: "Satrix MSCI World ESG Feeder ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.35,
        yield: 1.5,
        inception: "2020-09-10",
        startPrice: 75.30,
        description: "Tracks the MSCI World ESG Enhanced Focus Index, providing global developed market exposure with a heavy ESG integration slant."
    },
    // --- ADDED SA EQUITIES (5 ETFs) ---
    {
        ticker: "DIVTRX",
        name: "10X S&P SA Dividend Aristocrats ETF",
        issuer: "10X",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.32,
        yield: 5.8,
        inception: "2014-04-14",
        startPrice: 15.60,
        description: "Tracks the S&P South Africa Dividend Aristocrats Index, investing in JSE shares that have maintained stable or growing dividend payments over time."
    },
    {
        ticker: "STXVAL",
        name: "Satrix JSE Value ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.38,
        yield: 4.9,
        inception: "2020-04-20",
        startPrice: 8.90,
        description: "Tracks the FTSE/JSE Value Index, selecting JSE-listed shares offering high value characteristics based on book value, earnings, and cash flow yields."
    },
    {
        ticker: "STXSHR",
        name: "Satrix Shari'ah Top 40 ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.35,
        yield: 2.8,
        inception: "2010-09-01",
        startPrice: 32.40,
        description: "Tracks the FTSE/JSE Shari'ah Top 40 Index. Focuses on Top 40 entities compliant with Islamic Shari'ah investment guidelines."
    },
    {
        ticker: "NFEMOM",
        name: "NewFunds Momentum Equity ETF",
        issuer: "NewFunds",
        assetClass: "SA Equity",
        risk: "High",
        ter: 0.44,
        yield: 2.5,
        inception: "2012-01-26",
        startPrice: 19.50,
        description: "Tracks the Absa Wits Risk-Controlled Momentum Index. Employs a momentum filter on JSE equities to pick winning trends."
    },
    {
        ticker: "ETFSWX",
        name: "1nvest SWIX 40 ETF",
        issuer: "1nvest",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.20,
        yield: 3.2,
        inception: "2016-08-01",
        startPrice: 13.80,
        description: "Tracks the FTSE/JSE Shareholder Weighted Top 40 Index, balancing mining/resources weights relative to standard JSE Top 40."
    },
    // --- ADDED REAL ESTATE (2 ETFs) ---
    {
        ticker: "SYGND",
        name: "Sygnia Itrix Global Property ETF",
        issuer: "Sygnia",
        assetClass: "Real Estate",
        risk: "Medium",
        ter: 0.43,
        yield: 3.1,
        inception: "2017-10-30",
        startPrice: 32.10,
        description: "Sygnia's global property feeder tracking the S&P Global Property 40 Index, representing blue-chip commercial real estate worldwide."
    },
    {
        ticker: "STANREIT",
        name: "Stanlib Listed Property ETF",
        issuer: "Stanlib",
        assetClass: "Real Estate",
        risk: "High",
        ter: 0.31,
        yield: 8.0,
        inception: "2013-02-14",
        startPrice: 18.90,
        description: "Tracks the FTSE/JSE SA Listed Property Index (SAPY). Highly concentrated exposure to SA's top property investment companies."
    },
    // --- ADDED FIXED INCOME (4 ETFs) ---
    {
        ticker: "ETFILS",
        name: "1nvest Inflation-Linked Bond ETF",
        issuer: "1nvest",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 5.2,
        inception: "2019-06-01",
        startPrice: 65.40,
        description: "Tracks the FTSE/JSE Inflation-Linked Government Bond Index, protecting capital returns against South African inflation rate changes."
    },
    {
        ticker: "NFILB",
        name: "NewFunds Inflation-Linked Bond ETF",
        issuer: "NewFunds",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.28,
        yield: 5.0,
        inception: "2012-01-26",
        startPrice: 20.10,
        description: "Tracks the South African Government Inflation-Linked Bond Index, delivering stable nominal returns linked directly to CPI index adjustments."
    },
    {
        ticker: "STANBND",
        name: "Stanlib All Bond ETF",
        issuer: "Stanlib",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.26,
        yield: 9.3,
        inception: "2010-10-01",
        startPrice: 88.00,
        description: "Tracks the FTSE/JSE All Bond Index (ALBI), investing in high-grade liquid South African sovereign and corporate debt instruments."
    },
    {
        ticker: "ASHBND",
        name: "Ashburton Govt Inflation Linked ETF",
        issuer: "Ashburton",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.29,
        yield: 5.1,
        inception: "2009-05-18",
        startPrice: 66.80,
        description: "Tracks the FTSE/JSE Government Inflation-Linked Bond Index, giving direct exposure to SA sovereign inflation debt shields."
    },
    // --- ADDED PHYSICAL COMMODITIES (3 ETFs) ---
    {
        ticker: "GLDALL",
        name: "NewGold Palladium ETF",
        issuer: "Absa",
        assetClass: "Commodities",
        risk: "High",
        ter: 0.45,
        yield: 0.0,
        inception: "2014-03-27",
        startPrice: 185.00,
        description: "Physically backed palladium exchange-traded product managed by Absa. Offers direct, vault-stored physical palladium ZAR pricing."
    },
    {
        ticker: "GLDPLT",
        name: "NewGold Platinum ETF",
        issuer: "Absa",
        assetClass: "Commodities",
        risk: "High",
        ter: 0.45,
        yield: 0.0,
        inception: "2013-04-26",
        startPrice: 176.00,
        description: "Absa's physically backed platinum vehicle, tracking local ZAR platinum bullion spot prices with secure vault storage."
    },
    {
        ticker: "STXGLD",
        name: "Satrix Gold Feeder ETF",
        issuer: "Satrix",
        assetClass: "Commodities",
        risk: "Medium",
        ter: 0.29,
        yield: 0.0,
        inception: "2020-09-08",
        startPrice: 38.50,
        description: "Satrix's low-cost global gold feeder fund, tracking gold spot rates via global exchange-traded instruments."
    },

    // --- ADDITIONAL JSE LISTED REGISTRATIONS (61 ETFs) ---
    {
        ticker: "ASHT40",
        name: "Ashburton Top 40 ETF",
        issuer: "Ashburton",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.15,
        yield: 3.4,
        inception: "2008-10-15",
        startPrice: 68.20,
        description: "Tracks the JSE Top 40 Index, representing blue-chip South African companies."
    },
    {
        ticker: "ASHMID",
        name: "Ashburton MidCap ETF",
        issuer: "Ashburton",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.44,
        yield: 3.6,
        inception: "2012-08-15",
        startPrice: 7.95,
        description: "Tracks the JSE Mid Cap Index to capture SA's medium-sized enterprises."
    },
    {
        ticker: "ASHINF",
        name: "Ashburton Inflation Linked Bond ETF",
        issuer: "Ashburton",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.24,
        yield: 5.0,
        inception: "2009-05-18",
        startPrice: 66.85,
        description: "Tracks inflation-linked bonds for stable real returns."
    },
    {
        ticker: "ASHPPT",
        name: "Ashburton Property ETF",
        issuer: "Ashburton",
        assetClass: "Real Estate",
        risk: "High",
        ter: 0.29,
        yield: 7.8,
        inception: "2013-10-14",
        startPrice: 22.45,
        description: "Tracks South African property REITs for consistent high yield."
    },
    {
        ticker: "ASHGEQ",
        name: "Ashburton Global Equity ETF",
        issuer: "Ashburton",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.35,
        yield: 1.2,
        inception: "2020-03-01",
        startPrice: 15.60,
        description: "Tracks the MSCI World Index, providing direct Developed Markets exposure."
    },
    {
        ticker: "MAPPSG",
        name: "NewFunds MAPPS Growth ETF",
        issuer: "NewFunds",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.36,
        yield: 4.1,
        inception: "2011-05-25",
        startPrice: 24.50,
        description: "A multi-asset class ETF offering exposure to SA equities, bonds, and cash, targeting growth-seeking portfolios."
    },
    {
        ticker: "MAPPSP",
        name: "NewFunds MAPPS Protect ETF",
        issuer: "NewFunds",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.36,
        yield: 6.8,
        inception: "2011-05-25",
        startPrice: 21.20,
        description: "A conservative multi-asset class ETF prioritizing bonds and cash for capital preservation."
    },
    {
        ticker: "NFSH40",
        name: "NewFunds Shari'ah Top 40 ETF",
        issuer: "NewFunds",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.30,
        yield: 2.7,
        inception: "2009-04-06",
        startPrice: 32.50,
        description: "Tracks the JSE Shari'ah Top 40 index for Shari'ah-compliant investments."
    },
    {
        ticker: "NFGOVI",
        name: "NewFunds GOVI ETF",
        issuer: "NewFunds",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.22,
        yield: 9.3,
        inception: "2012-01-26",
        startPrice: 85.60,
        description: "Tracks the South African Government Bond index for liquid sovereign yield."
    },
    {
        ticker: "NFILBT",
        name: "NewFunds ILB ETF",
        issuer: "NewFunds",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.28,
        yield: 5.0,
        inception: "2012-01-26",
        startPrice: 62.10,
        description: "Tracks inflation-linked sovereign bonds to protect against local CPI rate rises."
    },
    {
        ticker: "NFEVOL",
        name: "NewFunds Low Volatility ETF",
        issuer: "NewFunds",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.44,
        yield: 3.5,
        inception: "2012-01-26",
        startPrice: 19.80,
        description: "Tracks JSE shares exhibiting low historical price volatility for defensive SA equity exposure."
    },
    {
        ticker: "SYGFNG",
        name: "Sygnia Itrix FANG+ ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.60,
        yield: 0.0,
        inception: "2020-09-18",
        startPrice: 48.50,
        description: "Tracks the NYSE FANG+ Index, capturing high-growth tech giants like Apple, Google, Nvidia, and Meta."
    },
    {
        ticker: "SYG1200",
        name: "Sygnia Itrix S&P Global 1200 ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.40,
        yield: 1.5,
        inception: "2018-05-18",
        startPrice: 91.50,
        description: "Tracks the S&P Global 1200 Index, spanning the world's most significant stock markets."
    },
    {
        ticker: "SYGBND",
        name: "Sygnia Itrix Solactive Active Green Bond ETF",
        issuer: "Sygnia",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.35,
        yield: 4.8,
        inception: "2021-03-24",
        startPrice: 85.00,
        description: "Invests in global green bonds to support sustainable ESG development."
    },
    {
        ticker: "SYGSL",
        name: "Sygnia Itrix Sustainable Leaders ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.45,
        yield: 1.1,
        inception: "2019-10-30",
        startPrice: 75.80,
        description: "Tracks global companies selected for strong environmental and leadership profiles."
    },
    {
        ticker: "SYGUSG",
        name: "Sygnia Itrix S&P 500 ESG ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.28,
        yield: 1.1,
        inception: "2021-06-01",
        startPrice: 62.40,
        description: "Feeder fund tracking the S&P 500 ESG index, aligning US large-caps with sustainability criteria."
    },
    {
        ticker: "SYGUKG",
        name: "Sygnia Itrix FTSE 100 ESG ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.32,
        yield: 3.2,
        inception: "2021-06-01",
        startPrice: 180.50,
        description: "Tracks the FTSE 100 ESG index, screening the UK's top 100 blue chips for ESG criteria."
    },
    {
        ticker: "SYGJPG",
        name: "Sygnia Itrix MSCI Japan ESG ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.32,
        yield: 1.8,
        inception: "2021-06-01",
        startPrice: 19.20,
        description: "Tracks the MSCI Japan ESG index, integrating sustainability into major Japanese corporates."
    },
    {
        ticker: "SYGEUG",
        name: "Sygnia Itrix Euro Stoxx 50 ESG ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.32,
        yield: 2.8,
        inception: "2021-06-01",
        startPrice: 88.00,
        description: "Tracks the Euro Stoxx 50 ESG index, screening Europe's top blue chips for ESG criteria."
    },
    {
        ticker: "SYGEMG",
        name: "Sygnia Itrix MSCI EM ESG ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.38,
        yield: 2.0,
        inception: "2021-06-01",
        startPrice: 17.50,
        description: "Tracks Emerging Markets screened for ESG sustainability metrics."
    },
    {
        ticker: "STXHC",
        name: "Satrix Healthcare Feeder ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.35,
        yield: 1.2,
        inception: "2020-10-22",
        startPrice: 12.40,
        description: "Tracks the MSCI World Healthcare index for global pharmaceuticals and biotech exposure."
    },
    {
        ticker: "STXSC",
        name: "Satrix Smart City Feeder ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.40,
        yield: 0.8,
        inception: "2020-11-20",
        startPrice: 15.60,
        description: "Focuses on companies advancing smart city infrastructure, clean energy, and connectivity."
    },
    {
        ticker: "STXIF",
        name: "Satrix Infrastructure Feeder ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.35,
        yield: 2.4,
        inception: "2021-02-28",
        startPrice: 28.50,
        description: "Tracks global sustainable infrastructure companies in energy, transport, and water."
    },
    {
        ticker: "STXGIF",
        name: "Satrix Global Infrastructure Feeder ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.40,
        yield: 2.6,
        inception: "2018-09-25",
        startPrice: 27.80,
        description: "Tracks the FTSE Global Core Infrastructure Index for global utility and energy pipelines."
    },
    {
        ticker: "STXWESG",
        name: "Satrix MSCI World ESG Feeder ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.35,
        yield: 1.3,
        inception: "2020-09-10",
        startPrice: 75.60,
        description: "Tracks global developed markets screened for ESG sustainability metrics."
    },
    {
        ticker: "STXEMG",
        name: "Satrix MSCI EM ESG Feeder ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.40,
        yield: 1.8,
        inception: "2020-09-10",
        startPrice: 18.20,
        description: "Tracks emerging market equities screened for sustainability and ESG leadership."
    },
    {
        ticker: "STXRAF",
        name: "Satrix RAFI 40 ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.38,
        yield: 4.2,
        inception: "2008-10-16",
        startPrice: 32.50,
        description: "Tracks the FTSE/JSE RAFI 40 Index, weighting JSE blue chips based on fundamental metrics (sales, dividends, book value)."
    },
    {
        ticker: "STXJSE",
        name: "Satrix JSE All Share Feeder ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.25,
        yield: 3.6,
        inception: "2021-04-20",
        startPrice: 65.40,
        description: "Tracks the JSE All Share Index, representing broad domestic South African equity market performance."
    },
    {
        ticker: "STXSA",
        name: "Satrix SA Beta ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.20,
        yield: 3.5,
        inception: "2021-04-20",
        startPrice: 15.20,
        description: "Simple, ultra-low cost SA equity index tracker tracking top JSE counters."
    },
    {
        ticker: "STXGLO",
        name: "Satrix Global Beta ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.30,
        yield: 1.5,
        inception: "2021-04-20",
        startPrice: 85.40,
        description: "Provides simple developed market international equity index exposure."
    },
    {
        ticker: "STXEM",
        name: "Satrix MSCI Emerging Markets ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.40,
        yield: 1.9,
        inception: "2021-04-20",
        startPrice: 17.20,
        description: "Tracks emergining market equities index to capture fast-growing international economies in ZAR."
    },
    {
        ticker: "10X500",
        name: "10X S&P 500 Index ETF",
        issuer: "10X",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.15,
        yield: 1.2,
        inception: "2018-03-01",
        startPrice: 58.00,
        description: "Tracks the S&P 500 Index. Formerly CoreShares S&P 500, offering low-cost US exposure."
    },
    {
        ticker: "10XWEAL",
        name: "10X Wealthy Shares ETF",
        issuer: "10X",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.30,
        yield: 4.8,
        inception: "2019-10-30",
        startPrice: 15.50,
        description: "Invests in high-quality dividend-yielding South African companies."
    },
    {
        ticker: "10XSB",
        name: "10X Scientific Beta Multi-Factor ETF",
        issuer: "10X",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.40,
        yield: 3.8,
        inception: "2019-10-30",
        startPrice: 16.50,
        description: "Employs multi-factor indexing to target value, size, momentum, and low-volatility JSE shares."
    },
    {
        ticker: "10XGLO",
        name: "10X Global Equity ETF",
        issuer: "10X",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.35,
        yield: 1.4,
        inception: "2018-03-14",
        startPrice: 91.80,
        description: "Low-cost global developed market index fund tracking major international blue chips."
    },
    {
        ticker: "10XSA",
        name: "10X SA Equity ETF",
        issuer: "10X",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.25,
        yield: 3.5,
        inception: "2016-05-13",
        startPrice: 28.20,
        description: "Tracks broad SA equity benchmarks for solid, diversified domestic exposure."
    },
    {
        ticker: "10XPROP",
        name: "10X Property Income ETF",
        issuer: "10X",
        assetClass: "Real Estate",
        risk: "High",
        ter: 0.35,
        yield: 8.2,
        inception: "2019-10-30",
        startPrice: 9.75,
        description: "High-yield commercial property trust tracker designed for consistent dividend distributions."
    },
    {
        ticker: "10XINFI",
        name: "10X Inflation Linked Bond ETF",
        issuer: "10X",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.28,
        yield: 4.9,
        inception: "2012-01-26",
        startPrice: 20.05,
        description: "Inflation-hedged bond tracker protecting purchasing power against CPI rate shocks."
    },
    {
        ticker: "10XCASH",
        name: "10X Cash ETF",
        issuer: "10X",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.12,
        yield: 8.2,
        inception: "2015-11-20",
        startPrice: 10.35,
        description: "Ultra-low volatility cash-like fund tracking short-term interest rates for compounding yield."
    },
    {
        ticker: "AMIB5",
        name: "AMI Big5 Index ETF",
        issuer: "Cloud Atlas",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.75,
        yield: 2.1,
        inception: "2018-06-01",
        startPrice: 12.50,
        description: "Invests in the largest blue-chip companies across the African continent (outside South Africa)."
    },
    {
        ticker: "AMIRE",
        name: "AMI Real Estate ETF",
        issuer: "Cloud Atlas",
        assetClass: "Real Estate",
        risk: "High",
        ter: 0.85,
        yield: 6.8,
        inception: "2018-06-01",
        startPrice: 9.80,
        description: "African property feeder tracking real estate developments across fast-growing African states."
    },
    {
        ticker: "AMIEQ",
        name: "AMI Equities ETF",
        issuer: "Cloud Atlas",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.75,
        yield: 2.0,
        inception: "2018-06-01",
        startPrice: 11.20,
        description: "Spans highly active corporate stocks across pan-African stock exchanges."
    },
    {
        ticker: "AMIBND",
        name: "AMI Sovereign Bonds ETF",
        issuer: "Cloud Atlas",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.65,
        yield: 8.8,
        inception: "2018-06-01",
        startPrice: 14.50,
        description: "Tracks high-yielding sovereign debt issues of leading African economies."
    },
    {
        ticker: "ETFEMA",
        name: "1nvest MSCI EM Asia Feeder ETF",
        issuer: "1nvest",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.45,
        yield: 1.6,
        inception: "2018-03-14",
        startPrice: 42.50,
        description: "Tracks the MSCI Emerging Markets Asia index, focused heavily on China, Taiwan, and Korea."
    },
    {
        ticker: "ETFWSR",
        name: "1nvest MSCI World SRI Feeder ETF",
        issuer: "1nvest",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.35,
        yield: 1.3,
        inception: "2021-02-28",
        startPrice: 75.60,
        description: "Tracks the MSCI World SRI Select index, filtering developed markets for high ESG/SRI ratings."
    },
    {
        ticker: "ETFGPT",
        name: "1nvest Global Property Feeder ETF",
        issuer: "1nvest",
        assetClass: "Real Estate",
        risk: "Medium",
        ter: 0.40,
        yield: 3.2,
        inception: "2018-03-01",
        startPrice: 31.50,
        description: "Tracks the S&P Global Property 40 Index for broad Developed Markets commercial REIT exposure."
    },
    {
        ticker: "ETFSOV",
        name: "1nvest SA Sovereign Bond ETF",
        issuer: "1nvest",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.20,
        yield: 9.4,
        inception: "2012-03-01",
        startPrice: 85.40,
        description: "Sovereign bond tracker offering safe JSE-listed debt yield backed by local government."
    },
    {
        ticker: "ETFCAS",
        name: "1nvest SA Cash ETF",
        issuer: "1nvest",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.15,
        yield: 8.1,
        inception: "2012-03-01",
        startPrice: 10.10,
        description: "Compounds monthly cash yields using short-term sovereign money market deposits."
    },
    {
        ticker: "FNBILB",
        name: "FNB Government Inflation Linked Bond ETF",
        issuer: "FNB",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 4.9,
        inception: "2018-05-18",
        startPrice: 62.50,
        description: "A feeder bond ETF tracking the JSE inflation-linked bond index for inflation protection."
    },
    {
        ticker: "FNBGOV",
        name: "FNB SA Sovereign Bond ETF",
        issuer: "FNB",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.22,
        yield: 9.3,
        inception: "2018-05-18",
        startPrice: 85.20,
        description: "Tracks the JSE Government Bond Index for sovereign debt income."
    },
    {
        ticker: "FNBCAS",
        name: "FNB SA Cash ETF",
        issuer: "FNB",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.15,
        yield: 8.0,
        inception: "2018-05-18",
        startPrice: 10.05,
        description: "An ultra-safe cash repository compounding at JSE short-term money market rates."
    },
    {
        ticker: "FNBEQ",
        name: "FNB SA Equity ETF",
        issuer: "FNB",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.20,
        yield: 3.4,
        inception: "2018-05-18",
        startPrice: 15.10,
        description: "Compounds domestic equities tracking the top listed counters on the JSE."
    },
    {
        ticker: "FNBGLO",
        name: "FNB Global Equity ETF",
        issuer: "FNB",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.35,
        yield: 1.4,
        inception: "2018-05-18",
        startPrice: 91.20,
        description: "Global developed market index feeder tracking international corporates in Rands."
    },
    {
        ticker: "STANINF",
        name: "Stanlib Inflation Linked Bond ETF",
        issuer: "Stanlib",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.26,
        yield: 5.1,
        inception: "2009-05-18",
        startPrice: 66.90,
        description: "Inflation-shielded bond tracker managed by Stanlib for steady purchasing-power compound."
    },
    {
        ticker: "STANEQ",
        name: "Stanlib SA Equity ETF",
        issuer: "Stanlib",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.22,
        yield: 3.5,
        inception: "2010-10-01",
        startPrice: 67.85,
        description: "Broad SA blue-chip equity tracker tracking larger capitalisation stocks on the JSE."
    },
    {
        ticker: "STANGLO",
        name: "Stanlib Global Equity ETF",
        issuer: "Stanlib",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.38,
        yield: 1.3,
        inception: "2010-10-01",
        startPrice: 91.50,
        description: "Offshore developed equities feeder managed by Stanlib for solid long-term Rand-hedge growth."
    },
    {
        ticker: "STANPT",
        name: "Stanlib Property ETF",
        issuer: "Stanlib",
        assetClass: "Real Estate",
        risk: "High",
        ter: 0.30,
        yield: 7.9,
        inception: "2013-02-14",
        startPrice: 18.85,
        description: "Stanlib property ETF tracking the FTSE/JSE Listed Property index for rental dividends."
    },
    {
        ticker: "GLDSVR",
        name: "NewGold Silver ETF",
        issuer: "Absa",
        assetClass: "Commodities",
        risk: "High",
        ter: 0.40,
        yield: 0.0,
        inception: "2015-08-01",
        startPrice: 85.50,
        description: "Vault-stored physical silver Good Delivery bullion spot price tracker managed by Absa."
    },
    {
        ticker: "ETFSVR",
        name: "1nvest Silver ETF",
        issuer: "1nvest",
        assetClass: "Commodities",
        risk: "High",
        ter: 0.35,
        yield: 0.0,
        inception: "2015-08-01",
        startPrice: 85.00,
        description: "Physically vault-stored silver Good Delivery bullion spot price tracker managed by 1nvest."
    },
    {
        ticker: "NFILBT2",
        name: "NewFunds Inflation Linked Bond ETF 2",
        issuer: "NewFunds",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.28,
        yield: 4.8,
        inception: "2012-01-26",
        startPrice: 19.20,
        description: "Secondary series inflation-hedged bond tracker managed by NewFunds."
    },
    {
        ticker: "NFGOVI2",
        name: "NewFunds Sovereign GOVI ETF 2",
        issuer: "NewFunds",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.22,
        yield: 9.2,
        inception: "2012-01-26",
        startPrice: 85.10,
        description: "Secondary series GOVI bond tracker managed by NewFunds."
    }
];

// Seedable pseudo-random number generator
// Ensures the generated prices are 100% deterministic based on the ETF ticker string
function createRandomGenerator(seedString) {
    let hash = 0;
    for (let i = 0; i < seedString.length; i++) {
        hash = seedString.charCodeAt(i) + ((hash << 5) - hash);
    }
    // Return seedable LCG state
    return function() {
        let x = Math.sin(hash++) * 10000;
        return x - Math.floor(x);
    };
}

// Generate price series over 250 trading days for each ETF
function generatePriceHistory(etf) {
    const days = 250;
    const rng = createRandomGenerator(etf.ticker);
    
    // Determine macro growth rates and volatilities per asset class
    let annualGrowth = 0.08; 
    let annualVolatility = 0.15;
    
    if (etf.assetClass === "SA Equity") {
        if (etf.ticker.includes("IND") || etf.ticker.includes("RES") || etf.ticker.includes("MOM")) {
            annualGrowth = 0.11;
            annualVolatility = 0.22;
        } else if (etf.ticker.includes("FIN") || etf.ticker.includes("DIV")) {
            annualGrowth = 0.07;
            annualVolatility = 0.16;
        } else {
            annualGrowth = 0.09;
            annualVolatility = 0.14;
        }
    } else if (etf.assetClass === "Global Equity") {
        if (etf.ticker.includes("4IR")) {
            annualGrowth = 0.19;
            annualVolatility = 0.25;
        } else if (etf.ticker.includes("CHN") || etf.ticker.includes("INDY") || etf.ticker.includes("EM")) {
            annualGrowth = 0.12;
            annualVolatility = 0.24;
        } else {
            annualGrowth = 0.14;
            annualVolatility = 0.15;
        }
    } else if (etf.assetClass === "Real Estate") {
        annualGrowth = 0.03;
        annualVolatility = 0.18;
    } else if (etf.assetClass === "Fixed Income") {
        if (etf.ticker.includes("TRACI")) {
            annualGrowth = 0.082;
            annualVolatility = 0.008; // Cash: extremely low vol, steady compound
        } else if (etf.ticker.includes("USD") || etf.ticker.includes("GGB") || etf.ticker.includes("WGB")) {
            annualGrowth = 0.11; // Global bonds: growth boosted by Rand weakening
            annualVolatility = 0.11;
        } else {
            annualGrowth = 0.085;
            annualVolatility = 0.045; // Local bonds: stable, moderate yield
        }
    } else if (etf.assetClass === "Commodities") {
        if (etf.ticker.includes("GLD")) {
            annualGrowth = 0.22; // Strong gold run simulated
            annualVolatility = 0.12;
        } else if (etf.ticker.includes("PLD")) {
            annualGrowth = -0.08; // Palladium decline simulated
            annualVolatility = 0.26;
        } else {
            annualGrowth = 0.05; // Platinum consolidation
            annualVolatility = 0.20;
        }
    }

    const dailyGrowth = annualGrowth / 250;
    const dailyVolatility = annualVolatility / Math.sqrt(250);
    
    let prices = [];
    let currentPrice = etf.startPrice;
    
    for (let d = 0; d < days; d++) {
        // Box-Muller transform for normally distributed shocks
        const u1 = rng() || 0.0001; // Avoid 0
        const u2 = rng() || 0.0001;
        const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
        
        // Geometric Brownian Motion step
        const dailyReturn = dailyGrowth + (dailyVolatility * z);
        currentPrice = currentPrice * (1 + dailyReturn);
        
        // Enforce a strict positive floor
        if (currentPrice < 0.01) currentPrice = 0.01;
        
        prices.push(parseFloat(currentPrice.toFixed(2)));
    }
    
    return prices;
}

// Enrich ETF with realistic Dividend Payable schedules and Top 10 Holdings
function enrichEtfMetadata(etf) {
    // 1. Determine Dividend Payable schedule
    let freq = "Quarterly";
    let months = "Mar • Jun • Sep • Dec";
    
    if (etf.assetClass === "SA Equity") {
        if (etf.ticker.includes("DIV")) {
            freq = "Quarterly";
            months = "Jan • Apr • Jul • Oct";
        } else if (etf.ticker.includes("VAL") || etf.ticker.includes("QUA")) {
            freq = "Semi-Annually";
            months = "Jun • Dec";
        } else {
            freq = "Quarterly";
            months = "Mar • Jun • Sep • Dec";
        }
    } else if (etf.assetClass === "Global Equity") {
        if (etf.ticker.includes("NDQ") || etf.ticker.includes("4IR") || etf.ticker.includes("5IT")) {
            freq = "Accumulating";
            months = "No Payout (Reinvested)";
            etf.yield = 0.0; // Ensure consistency
        } else if (etf.ticker.includes("DIV") || etf.ticker.includes("ARI")) {
            freq = "Quarterly";
            months = "Jan • Apr • Jul • Oct";
        } else {
            freq = "Semi-Annually";
            months = "Jan • Jul";
        }
    } else if (etf.assetClass === "Real Estate") {
        freq = "Quarterly";
        months = "Mar • Jun • Sep • Dec";
    } else if (etf.assetClass === "Fixed Income") {
        if (etf.ticker.includes("TRACI")) {
            freq = "Monthly";
            months = "Monthly compounding";
        } else {
            freq = "Quarterly";
            months = "Mar • Jun • Sep • Dec";
        }
    } else if (etf.assetClass === "Commodities") {
        freq = "Accumulating";
        months = "No distributions (Bullion)";
        etf.yield = 0.0; // Commodities do not yield distributions
    }
    
    etf.payoutFrequency = freq;
    etf.payoutMonths = months;

    // 2. Generate highly realistic Top 10 Holdings
    let holdings = [];
    const seed = etf.ticker;
    const rng = createRandomGenerator(seed);

    if (etf.assetClass === "SA Equity") {
        const saPool = [
            { name: "Naspers Ltd", weight: 14.5 },
            { name: "Cie Financiere Richemont SA", weight: 12.8 },
            { name: "FirstRand Ltd", weight: 8.5 },
            { name: "Anglo American PLC", weight: 7.6 },
            { name: "Standard Bank Group Ltd", weight: 6.8 },
            { name: "MTN Group Ltd", weight: 5.4 },
            { name: "Gold Fields Ltd", weight: 4.8 },
            { name: "Capitec Bank Holdings Ltd", weight: 4.5 },
            { name: "Sanlam Ltd", weight: 4.2 },
            { name: "Bid Corp Ltd", weight: 3.8 },
            { name: "Shoprite Holdings Ltd", weight: 3.5 },
            { name: "Sasol Ltd", weight: 3.2 },
            { name: "Absa Group Ltd", weight: 3.0 },
            { name: "Impala Platinum Holdings Ltd", weight: 2.8 },
            { name: "Sibanye Stillwater Ltd", weight: 2.5 },
            { name: "Nedbank Group Ltd", weight: 2.4 },
            { name: "Woolworths Holdings Ltd", weight: 2.2 },
            { name: "AngloGold Ashanti plc", weight: 2.1 },
            { name: "Growthpoint Properties Ltd", weight: 1.8 }
        ];

        // If sector specific, filter pool
        let selectedPool = [...saPool];
        if (etf.ticker.includes("IND")) {
            selectedPool = saPool.filter(h => ["Naspers Ltd", "Cie Financiere Richemont SA", "MTN Group Ltd", "Bid Corp Ltd", "Shoprite Holdings Ltd", "Sasol Ltd", "Woolworths Holdings Ltd"].includes(h.name) || rng() > 0.5);
        } else if (etf.ticker.includes("FIN")) {
            selectedPool = saPool.filter(h => ["FirstRand Ltd", "Standard Bank Group Ltd", "Capitec Bank Holdings Ltd", "Sanlam Ltd", "Absa Group Ltd", "Nedbank Group Ltd"].includes(h.name) || rng() > 0.5);
        } else if (etf.ticker.includes("RES")) {
            selectedPool = saPool.filter(h => ["Anglo American PLC", "Gold Fields Ltd", "Sasol Ltd", "Impala Platinum Holdings Ltd", "Sibanye Stillwater Ltd", "AngloGold Ashanti plc"].includes(h.name) || rng() > 0.5);
        } else if (etf.ticker.includes("DIV") || etf.ticker.includes("VAL")) {
            // Shuffle and boost dividend yields
            selectedPool = selectedPool.sort(() => rng() - 0.5);
        }

        // Build top 10
        let currentWeightSum = 0;
        const count = Math.min(10, selectedPool.length);
        for (let i = 0; i < count; i++) {
            const rawWeight = selectedPool[i].weight * (0.8 + rng() * 0.4);
            holdings.push({ name: selectedPool[i].name, weight: rawWeight });
            currentWeightSum += rawWeight;
        }
        
        // Normalize weights to sum up to approx 50-70% (rest is other minor shares)
        const targetSum = 55 + rng() * 15;
        holdings.forEach(h => h.weight = parseFloat(((h.weight / currentWeightSum) * targetSum).toFixed(2)));
        holdings.sort((a, b) => b.weight - a.weight);

    } else if (etf.assetClass === "Global Equity") {
        const globalPool = [
            { name: "Microsoft Corp", weight: 11.2 },
            { name: "Apple Inc", weight: 10.5 },
            { name: "NVIDIA Corp", weight: 9.8 },
            { name: "Amazon.com Inc", weight: 6.5 },
            { name: "Alphabet Inc Class A", weight: 5.2 },
            { name: "Meta Platforms Inc Class A", weight: 4.8 },
            { name: "Tesla Inc", weight: 3.5 },
            { name: "Berkshire Hathaway Inc Class B", weight: 3.2 },
            { name: "Eli Lilly & Co", weight: 2.8 },
            { name: "Broadcom Inc", weight: 2.5 },
            { name: "JPMorgan Chase & Co", weight: 2.2 },
            { name: "Tencent Holdings Ltd", weight: 4.5 },
            { name: "Taiwan Semiconductor Mfg Co", weight: 5.8 },
            { name: "Alibaba Group Holding Ltd", weight: 3.2 },
            { name: "Samsung Electronics Co Ltd", weight: 2.9 },
            { name: "ASML Holding NV", weight: 2.4 }
        ];

        let selectedPool = [...globalPool];
        if (etf.ticker.includes("NDQ") || etf.ticker.includes("5IT") || etf.ticker.includes("4IR")) {
            selectedPool = globalPool.filter(h => ["Microsoft Corp", "Apple Inc", "NVIDIA Corp", "Amazon.com Inc", "Alphabet Inc Class A", "Meta Platforms Inc Class A", "Tesla Inc", "Broadcom Inc", "ASML Holding NV"].includes(h.name) || rng() > 0.6);
        } else if (etf.ticker.includes("CHN")) {
            selectedPool = globalPool.filter(h => ["Tencent Holdings Ltd", "Alibaba Group Holding Ltd", "Taiwan Semiconductor Mfg Co", "Samsung Electronics Co Ltd"].includes(h.name) || rng() > 0.4);
        } else if (etf.ticker.includes("INDY") || etf.ticker.includes("EM")) {
            selectedPool = globalPool.filter(h => ["Taiwan Semiconductor Mfg Co", "Tencent Holdings Ltd", "Samsung Electronics Co Ltd", "Alibaba Group Holding Ltd"].includes(h.name) || rng() > 0.5);
        }

        let currentWeightSum = 0;
        const count = Math.min(10, selectedPool.length);
        for (let i = 0; i < count; i++) {
            const rawWeight = selectedPool[i].weight * (0.8 + rng() * 0.4);
            holdings.push({ name: selectedPool[i].name, weight: rawWeight });
            currentWeightSum += rawWeight;
        }

        const targetSum = 50 + rng() * 15;
        holdings.forEach(h => h.weight = parseFloat(((h.weight / currentWeightSum) * targetSum).toFixed(2)));
        holdings.sort((a, b) => b.weight - a.weight);

    } else if (etf.assetClass === "Real Estate") {
        const propPool = [
            { name: "Growthpoint Properties Ltd", weight: 16.5 },
            { name: "Redefine Properties Ltd", weight: 13.2 },
            { name: "NEPI Rockcastle N.V.", weight: 12.8 },
            { name: "Vukile Property Fund Ltd", weight: 9.4 },
            { name: "Fortress Real Estate Inv B", weight: 8.5 },
            { name: "Equites Land Corp Ltd", weight: 7.2 },
            { name: "Resilient REIT Ltd", weight: 6.8 },
            { name: "Hyprop Investments Ltd", weight: 5.9 },
            { name: "Sirius Real Estate Ltd", weight: 5.2 },
            { name: "Attacq Ltd", weight: 4.8 },
            { name: "Prologis Inc REIT (US)", weight: 6.5 },
            { name: "Equinix Inc REIT (US)", weight: 5.8 }
        ];

        let selectedPool = [...propPool];
        if (etf.ticker.includes("GLOBAL") || etf.ticker.includes("GP")) {
            // Boost global REITs
            selectedPool = propPool.filter(h => ["NEPI Rockcastle N.V.", "Prologis Inc REIT (US)", "Equinix Inc REIT (US)", "Sirius Real Estate Ltd"].includes(h.name) || rng() > 0.5);
        } else {
            // Keep local REITs
            selectedPool = propPool.filter(h => !h.name.includes("(US)"));
        }

        let currentWeightSum = 0;
        const count = Math.min(10, selectedPool.length);
        for (let i = 0; i < count; i++) {
            const rawWeight = selectedPool[i].weight * (0.8 + rng() * 0.4);
            holdings.push({ name: selectedPool[i].name, weight: rawWeight });
            currentWeightSum += rawWeight;
        }

        const targetSum = 65 + rng() * 15;
        holdings.forEach(h => h.weight = parseFloat(((h.weight / currentWeightSum) * targetSum).toFixed(2)));
        holdings.sort((a, b) => b.weight - a.weight);

    } else if (etf.assetClass === "Fixed Income") {
        const bondPool = [
            { name: "RSA Sovereign Bond R186 (10.5% coupon)", weight: 18.5 },
            { name: "RSA Sovereign Bond R2030 (8.0% coupon)", weight: 15.2 },
            { name: "RSA Sovereign Bond R2032 (8.25% coupon)", weight: 14.8 },
            { name: "RSA Sovereign Bond R2035 (8.875% coupon)", weight: 12.5 },
            { name: "RSA Sovereign Bond R2040 (9.0% coupon)", weight: 10.8 },
            { name: "RSA Sovereign Bond R2044 (8.75% coupon)", weight: 9.5 },
            { name: "RSA Sovereign Bond R2048 (8.75% coupon)", weight: 8.2 },
            { name: "Standard Bank NCD (Cash Certificate)", weight: 15.0 },
            { name: "Absa Bank NCD (Cash Certificate)", weight: 12.5 },
            { name: "FirstRand Bank NCD (Cash Certificate)", weight: 11.8 },
            { name: "Nedbank Group NCD (Cash Certificate)", weight: 10.5 },
            { name: "US short-term Treasury Bills (USD)", weight: 22.0 },
            { name: "US 10-Year Government Notes (USD)", weight: 18.0 }
        ];

        let selectedPool = [...bondPool];
        if (etf.ticker.includes("TRACI")) {
            selectedPool = bondPool.filter(h => h.name.includes("NCD"));
        } else if (etf.ticker.includes("USD") || etf.ticker.includes("GGB") || etf.ticker.includes("WGB")) {
            selectedPool = bondPool.filter(h => h.name.includes("US") || rng() > 0.7);
        } else {
            selectedPool = bondPool.filter(h => h.name.includes("RSA") || rng() > 0.7);
        }

        let currentWeightSum = 0;
        const count = Math.min(10, selectedPool.length);
        for (let i = 0; i < count; i++) {
            const rawWeight = selectedPool[i].weight * (0.8 + rng() * 0.4);
            holdings.push({ name: selectedPool[i].name, weight: rawWeight });
            currentWeightSum += rawWeight;
        }

        const targetSum = 75 + rng() * 15;
        holdings.forEach(h => h.weight = parseFloat(((h.weight / currentWeightSum) * targetSum).toFixed(2)));
        holdings.sort((a, b) => b.weight - a.weight);

    } else if (etf.assetClass === "Commodities") {
        let metalType = "Gold";
        if (etf.ticker.includes("PLT")) metalType = "Platinum";
        else if (etf.ticker.includes("PLD")) metalType = "Palladium";

        holdings = [
            { name: `Physical ${metalType} London Good Delivery Bars (Vaulted)`, weight: 94.5 + rng() * 3.5 },
            { name: `Refined Spot ${metalType} Custodian Reserves`, weight: 1.5 + rng() * 2.0 },
            { name: "Liquid Settlement Cash Reserve", weight: 0.2 + rng() * 0.8 }
        ];
        holdings.sort((a, b) => b.weight - a.weight);
    }

    etf.holdings = holdings;
}

// Attach prices and calculate short-term / long-term returns for sorting
etfs.forEach(etf => {
    etf.history = generatePriceHistory(etf);
    
    // Enrich with payable schedules and holdings
    enrichEtfMetadata(etf);
    
    // Historical performance helpers
    const current = etf.history[etf.history.length - 1];
    const d30 = etf.history[etf.history.length - 21] || etf.history[0];
    const d90 = etf.history[etf.history.length - 63] || etf.history[0];
    const d180 = etf.history[etf.history.length - 126] || etf.history[0];
    const d250 = etf.history[0];
    
    etf.r30 = parseFloat(((current - d30) / d30 * 100).toFixed(2));
    etf.r90 = parseFloat(((current - d90) / d90 * 100).toFixed(2));
    etf.r180 = parseFloat(((current - d180) / d180 * 100).toFixed(2));
    etf.r250 = parseFloat(((current - d250) / d250 * 100).toFixed(2)); // Approx 1-Year return
});

// Predefined investment portfolios
const portfolios = [
    {
        id: "aggressive",
        name: "Aggressive Portfolio",
        tagline: "Capital Maximiser",
        risk: "High",
        description: "Optimised for aggressive wealth compounding. Heavily exposes capital to global disruptive tech indices, high-growth emerging markets (China/India), and volatile JSE mining commodity assets. Features maximum capital growth potential with corresponding volatility.",
        rationale: "Designed for younger investors with a multi-decade time horizon who can comfortably withstand steep short-term market corrections. By avoiding fixed income and prioritizing high-beta equities (such as Sygnia 4IR Tech and Satrix Resources) alongside physically backed platinum, this portfolio capitalizes on secular growth trends and commodities supercycles. Global feeder funds also act as a shield against structural depreciation of the South African Rand.",
        allocations: {
            "SYG4IR": 30, // 30% Global Tech
            "SYG500": 20, // 20% US Large Cap
            "STXRES": 15, // 15% SA Mining / Resources
            "STXINDY": 15, // 15% Emerging India Feeder
            "STXIND": 10,  // 10% SA Industrial giants
            "PLT": 10     // 10% Platinum commodity
        }
    },
    {
        id: "growth",
        name: "Growth Portfolio",
        tagline: "Wealth Accumulator",
        risk: "Medium-High",
        description: "A classic balanced equity portfolio combining domestic JSE leaders with global developed blue chips. Allocates a small satellite portion to safe-haven gold to dampen broad market equity drawdowns.",
        rationale: "The Growth portfolio strikes a healthy equilibrium between local and international equity markets. Anchored by the Satrix Top 40 and MSCI World Feeder, it captures core corporate earnings globally and locally. A 10% allocation to physically backed Gold (GLD) provides an excellent negative correlation during equity corrections, enhancing the portfolio's overall Sharpe ratio. Excellent for investors in their primary earning years seeking steady capital growth.",
        allocations: {
            "STXWDM": 35, // 35% Global Developed Equity
            "STX40": 30,  // 30% SA Top 40 Blue Chips
            "SYG500": 15, // 15% US Large Cap
            "STXDIV": 10, // 10% SA High Yield Dividends
            "GLD": 10     // 10% Safe Haven Gold
        }
    },
    {
        id: "stable",
        name: "Stable Portfolio",
        tagline: "Capital Preserver",
        risk: "Low-Medium",
        description: "Emphasizes capital preservation, income safety, and purchasing-power defense. Balanced heavily toward high-yielding SA government bonds, inflation-linked assets, cash, and global sovereigns to shield against Rand shocks.",
        rationale: "Perfect for pre-retirement planning or capital storage. The portfolio prioritizes stable fixed-income assets. South African Government Bonds (STGVI) provide high nominal interest yields (9%+), while Inflation-Linked Bonds (STXILB) protect purchasing power against rising local consumer prices (CPI). A substantial cash buffer (TRACI) eliminates capital risk, while 1nvest US Treasuries (ETFUSD) act as a liquidity anchor that spikes in Rand value during global market flights to safety.",
        allocations: {
            "STGVI": 25,  // 25% JSE Government Bonds (9.5% yield)
            "TRACI": 25,  // 25% Cash / Money Market
            "STXILB": 20, // 20% Inflation-Linked Sovereign Bonds
            "ETFUSD": 15, // 15% US Treasuries (ZAR Rand-Hedge)
            "STX40": 10,  // 10% SA Equities (conservative growth)
            "GLD": 5      // 5% Gold hedging
        }
    },
    {
        id: "income",
        name: "Income Generating",
        tagline: "Dividend Machine",
        risk: "Medium",
        description: "Specially formulated to maximize regular, liquid payouts. Spreads capital across high-yield JSE dividend equities, high-yielding local property trusts (REITs), sovereign bonds, and high-interest cash.",
        rationale: "Tailored for post-retirement investors or income-focused individuals requiring steady cash distributions. By targeting Satrix Property (REITs paying high rental yields), Satrix Dividend Plus (JSE's top 30 dividend-yielding stocks), and local sovereign bonds, this portfolio generates a blended yield exceeding 8% per annum. The TRACI cash allocation supports liquid monthly withdrawals without forcing premature sales of capital assets.",
        allocations: {
            "STXDIV": 30,  // 30% High Yield SA Equities (6.8% yield)
            "STXPRO": 25,  // 25% SA Property Trusts (7.9% yield)
            "STGVI": 25,   // 25% Sovereign Debt (9.5% yield)
            "TRACI": 15,   // 15% Cash Yield (8.2% yield)
            "SYGP": 5      // 5% Global Property
        }
    }
];

// Programmatically compile the AI portfolio using Markowitz Efficient Frontier Optimizer
function computeAiPortfolio() {
    // Sort ETFs by 1-year return descending to find the top assets
    const sortedEtfs = [...etfs].filter(e => e.r250 !== undefined).sort((a, b) => b.r250 - a.r250);
    
    // Take the top 4 best-performing JSE ETFs as our asset universe
    const universe = sortedEtfs.slice(0, 4);
    const n = universe.length;
    if (n === 0) return;

    // 1. Calculate daily returns for each asset
    const dailyReturns = [];
    const meanReturns = []; // Expected daily return per asset
    
    universe.forEach((etf, assetIndex) => {
        const prices = etf.history;
        const returns = [];
        let sum = 0;
        for (let i = 1; i < prices.length; i++) {
            const r = (prices[i] - prices[i - 1]) / prices[i - 1];
            returns.push(r);
            sum += r;
        }
        dailyReturns.push(returns);
        meanReturns.push(sum / returns.length);
    });

    // 2. Calculate Covariance Matrix
    const covMatrix = [];
    const len = dailyReturns[0].length;
    for (let i = 0; i < n; i++) {
        covMatrix[i] = [];
        for (let j = 0; j < n; j++) {
            let covSum = 0;
            const meanI = meanReturns[i];
            const meanJ = meanReturns[j];
            for (let t = 0; t < len; t++) {
                covSum += (dailyReturns[i][t] - meanI) * (dailyReturns[j][t] - meanJ);
            }
            covMatrix[i][j] = covSum / (len - 1);
        }
    }

    // 3. Monte Carlo search solver to find the Max Sharpe Ratio (Tangency Portfolio)
    const riskFreeRateAnnual = 0.07; // 7.0% risk-free rate for South Africa ZAR cash yields
    let bestSharpe = -Infinity;
    let bestWeights = Array(n).fill(1 / n); // Fallback to balanced uniform weights
    let bestReturnAnnual = 0;
    let bestVolAnnual = 0;
    
    const frontierPoints = []; // Capture simulated coordinates for Efficient Frontier plot
    
    // Run 3000 simulations to search the weights space deterministically
    const seed = "optimal-frontier-mpt";
    let hash = 0;
    for (let i = 0; i < seed.length; i++) hash = seed.charCodeAt(i) + ((hash << 5) - hash);
    function deterministicRng() {
        let x = Math.sin(hash++) * 10000;
        return x - Math.floor(x);
    }

    for (let sim = 0; sim < 3000; sim++) {
        // Generate n random weights summing to 1.0
        let rawWeights = [];
        let sumWeights = 0;
        for (let i = 0; i < n; i++) {
            const w = deterministicRng();
            rawWeights.push(w);
            sumWeights += w;
        }
        const weights = rawWeights.map(w => w / sumWeights);

        // Expected daily portfolio return
        let portDailyReturn = 0;
        for (let i = 0; i < n; i++) {
            portDailyReturn += weights[i] * meanReturns[i];
        }
        const portReturnAnnual = portDailyReturn * 250; // Annualized

        // Portfolio variance: weights^T * covMatrix * weights
        let portVariance = 0;
        for (let i = 0; i < n; i++) {
            for (let j = 0; j < n; j++) {
                portVariance += weights[i] * weights[j] * covMatrix[i][j];
            }
        }
        const portVolDaily = Math.sqrt(Math.max(0, portVariance));
        const portVolAnnual = portVolDaily * Math.sqrt(250); // Annualized standard deviation

        // Sharpe Ratio
        const sharpe = portVolAnnual > 0.0001 ? (portReturnAnnual - riskFreeRateAnnual) / portVolAnnual : -99;

        // Save a representative subset of simulated coordinates
        if (sim % 4 === 0 && portVolAnnual > 0) {
            frontierPoints.push({
                x: parseFloat((portVolAnnual * 100).toFixed(2)),
                y: parseFloat((portReturnAnnual * 100).toFixed(2))
            });
        }

        if (sharpe > bestSharpe) {
            bestSharpe = sharpe;
            bestWeights = weights;
            bestReturnAnnual = portReturnAnnual;
            bestVolAnnual = portVolAnnual;
        }
    }

    // 4. Assign weight percentages (rounded to integers summing to 100)
    const allocations = {};
    let allocatedSum = 0;
    universe.forEach((etf, idx) => {
        const weightPct = Math.round(bestWeights[idx] * 100);
        allocations[etf.ticker] = weightPct;
        allocatedSum += weightPct;
    });

    // Handle rounding errors to sum strictly up to 100%
    if (allocatedSum !== 100) {
        const diff = 100 - allocatedSum;
        const firstTicker = universe[0].ticker;
        allocations[firstTicker] += diff;
    }

    // 5. Structure the AI Predefined Portfolio
    const aiPortfolio = {
        id: "ai",
        name: "AI Optimized Portfolio",
        tagline: "Markowitz Tangency Strategy",
        risk: "High",
        description: `Constructed dynamically via the **Markowitz Efficient Frontier optimizer**. The engine ran 3,000 simulations over our top performing universe (${universe.map(e => e.ticker).join(", ")}) to maximize risk-adjusted yields. Daily covariance metrics were solved to locate the optimal risk-return boundary.`,
        rationale: `Efficient Frontier Solved! **Max Sharpe Ratio: ${bestSharpe.toFixed(2)}** (Expected Return: **${(bestReturnAnnual * 100).toFixed(1)}%**, Annualized Volatility: **${(bestVolAnnual * 100).toFixed(1)}%**). Restructured allocations are: ${universe.map(e => `${e.ticker} (${allocations[e.ticker]}%)`).join(" • ")}. This maximizes returns while minimizing core cross-asset covariance risk!`,
        allocations: allocations,
        optimalPoint: {
            x: parseFloat((bestVolAnnual * 100).toFixed(2)),
            y: parseFloat((bestReturnAnnual * 100).toFixed(2)),
            label: "AI Optimized Portfolio (Max Sharpe)"
        },
        frontierPoints: frontierPoints
    };

    portfolios.unshift(aiPortfolio); // Insert at the front so it stands next to Aggressive
}

// Compute the AI portfolio allocations
computeAiPortfolio();

// Export modules for ES6 if required, or assign to window for direct browser usage
if (typeof window !== "undefined") {
    window.JSE_DATA = { etfs, portfolios, generatePriceHistory, enrichEtfMetadata };
}
if (typeof module !== "undefined" && module.exports) {
    module.exports = { etfs, portfolios, generatePriceHistory, enrichEtfMetadata };
}

