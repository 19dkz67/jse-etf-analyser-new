// JSE ETFs Database - 50 exchange traded funds across sectors
// Seedable pseudo-random generator is used to generate realistic deterministic daily pricing for backtesting

var etfs = [
    {
        ticker: "27FGMF",
        name: "27four Global Multi-Factor Equity AMETF ()",
        issuer: "27four",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 1.7,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of 27four Global Multi-Factor Equity AMETF ()."
    },
    {
        ticker: "27FGSE",
        name: "27four Global Shariah Equity AMETF ()",
        issuer: "27four",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 1.5,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of 27four Global Shariah Equity AMETF ()."
    },
    {
        ticker: "27FLCE",
        name: "27four Large Cap Equity AMETF ()",
        issuer: "27four",
        assetClass: "SA Equity",
        risk: "Medium-High",
        ter: 0.25,
        yield: 3.1,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of 27four Large Cap Equity AMETF ()."
    },
    {
        ticker: "27FSMF",
        name: "27four SA Multi-Factor Equity AMETF ()",
        issuer: "27four",
        assetClass: "SA Equity",
        risk: "Medium-High",
        ter: 0.25,
        yield: 3.6,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of 27four SA Multi-Factor Equity AMETF ()."
    },
    {
        ticker: "91DINC",
        name: "Ninety One Diversified Income Prescient Feeder AMETF ()",
        issuer: "Prescient",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 8.6,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Ninety One Diversified Income Prescient Feeder AMETF ()."
    },
    {
        ticker: "91GINC",
        name: "Ninety One Global Diversified Income Prescient Feeder AMETF ()",
        issuer: "Prescient",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 5.4,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Ninety One Global Diversified Income Prescient Feeder AMETF ()."
    },
    {
        ticker: "AAGEET",
        name: "Anchor EasyETFs Aspirant Global Equity Actively Managed ETF",
        issuer: "Anchor",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 1.4,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Anchor EasyETFs Aspirant Global Equity Actively Managed ETF."
    },
    {
        ticker: "AASAET",
        name: "Anchor EasyETFs Aspirant SA Equity Actively Managed ETF",
        issuer: "Anchor",
        assetClass: "SA Equity",
        risk: "Medium-High",
        ter: 0.25,
        yield: 2.9,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Anchor EasyETFs Aspirant SA Equity Actively Managed ETF."
    },
    {
        ticker: "ADXWWE",
        name: "Adviceworx Worldwide Equity Prescient AMETF ()",
        issuer: "Prescient",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 1.5,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Adviceworx Worldwide Equity Prescient AMETF ()."
    },
    {
        ticker: "AGOGB",
        name: "Allan Gray-Orbis Global Balanced Feeder AMETF ()",
        issuer: "Allan Gray",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 2.8,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Allan Gray-Orbis Global Balanced Feeder AMETF ()."
    },
    {
        ticker: "AGOGE",
        name: "Allan Gray-Orbis Global Equity Feeder AMETF ()",
        issuer: "Allan Gray",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 1.8,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Allan Gray-Orbis Global Equity Feeder AMETF ()."
    },
    {
        ticker: "AMPSTI",
        name: "Amplify Strategic Income Satrix Feeder AMETF ()",
        issuer: "Satrix",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 8.7,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Amplify Strategic Income Satrix Feeder AMETF ()."
    },
    {
        ticker: "APACXJ",
        name: "10X All Asia Actively Managed ETF",
        issuer: "10X",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 2.8,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of 10X All Asia Actively Managed ETF."
    },
    {
        ticker: "AQUA",
        name: "Numoro AQUA Global Multi-Asset Actively Managed ETF",
        issuer: "Numoro",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 3.2,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Numoro AQUA Global Multi-Asset Actively Managed ETF."
    },
    {
        ticker: "ASIETF",
        name: "Arysteq Short Term Income Actively Managed ETF",
        issuer: "Arysteq",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 8.4,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Arysteq Short Term Income Actively Managed ETF."
    },
    {
        ticker: "CARTBL",
        name: "Cartesian EasyETFs Balanced Actively Managed ETF",
        issuer: "Cartesian",
        assetClass: "SA Equity",
        risk: "Medium-High",
        ter: 0.25,
        yield: 3.8,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Cartesian EasyETFs Balanced Actively Managed ETF."
    },
    {
        ticker: "COGCAP",
        name: "Coronation Global Capital Plus Prescient Feeder AMETF ()",
        issuer: "Prescient",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 3.5,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Coronation Global Capital Plus Prescient Feeder AMETF ()."
    },
    {
        ticker: "COGEM",
        name: "Coronation Global Emerging Markets Prescient Feeder AMETF ()",
        issuer: "Prescient",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 2.1,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Coronation Global Emerging Markets Prescient Feeder AMETF ()."
    },
    {
        ticker: "COGES",
        name: "Coronation Global Equity Select Prescient Feeder AMETF ()",
        issuer: "Prescient",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 1.6,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Coronation Global Equity Select Prescient Feeder AMETF ()."
    },
    {
        ticker: "COGMAN",
        name: "Coronation Global Managed Prescient Feeder AMETF ()",
        issuer: "Prescient",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 2.7,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Coronation Global Managed Prescient Feeder AMETF ()."
    },
    {
        ticker: "COGOE",
        name: "Coronation Global Opportunitie Equity Prescient Feeder AMETF ()",
        issuer: "Prescient",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 1.5,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Coronation Global Opportunitie Equity Prescient Feeder AMETF ()."
    },
    {
        ticker: "COOPTI",
        name: "Coronation Global Optimum Growth Prescient Feeder AMETF ()",
        issuer: "Prescient",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 1.8,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Coronation Global Optimum Growth Prescient Feeder AMETF ()."
    },
    {
        ticker: "COUSDI",
        name: "Coronation Global Strategic USD Inc Prescient Feeder AMETF ()",
        issuer: "Prescient",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 5.2,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Coronation Global Strategic USD Inc Prescient Feeder AMETF ()."
    },
    {
        ticker: "CSGOVI",
        name: "10X Wealth GOVI Bond ETF",
        issuer: "10X",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 9.8,
        inception: "2021-06-30",
        startPrice: 11.50,
        description: "Tracks the South African Government Bond Index (GOVI). Offers reliable sovereign fixed income yield."
    },
    {
        ticker: "CSP500",
        name: "10X S&P 500 ETF",
        issuer: "10X",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 1.3,
        inception: "2021-06-30",
        startPrice: 115.00,
        description: "Tracks the index performance of 10X S&P 500 ETF."
    },
    {
        ticker: "CSPROP",
        name: "10X SA Property Income ETF",
        issuer: "10X",
        assetClass: "Real Estate",
        risk: "High",
        ter: 0.35,
        yield: 7.8,
        inception: "2019-10-30",
        startPrice: 14.15,
        description: "Tracks the Capped Property Co-Weight Index. Specifically targets JSE property shares selected for consistent distribution yields."
    },
    {
        ticker: "CSYSB",
        name: "10X Yield Selected Bond ETF",
        issuer: "10X",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 9.4,
        inception: "2021-06-30",
        startPrice: 12.30,
        description: "Tracks the index performance of 10X Yield Selected Bond ETF."
    },
    {
        ticker: "CTOP50",
        name: "10X S&P SA Top 50 ETF",
        issuer: "10X",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.20,
        yield: 3.6,
        inception: "2016-05-13",
        startPrice: 42.40,
        description: "Tracks the FTSE/JSE Top 50 Index. Formerly CoreShares Top 50, it offers broader coverage of the South African equity market by holding the largest 50 shares."
    },
    {
        ticker: "DCCUS2",
        name: "FNB 2YR Dollar Custodial Certificates",
        issuer: "FNB",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 4.8,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of FNB 2YR Dollar Custodial Certificates."
    },
    {
        ticker: "DCCUSD",
        name: "FRB Dollar Custodial Certificates",
        issuer: "FirstRand",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 4.8,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of FRB Dollar Custodial Certificates."
    },
    {
        ticker: "EASY3",
        name: "EasyETFs CPI + 3 Actively Managed Exchange Traded Fund ()",
        issuer: "EasyETFs",
        assetClass: "SA Equity",
        risk: "Medium-High",
        ter: 0.25,
        yield: 0.0,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of EasyETFs CPI + 3 Actively Managed Exchange Traded Fund ()."
    },
    {
        ticker: "EASY5",
        name: "EasyETFs CPI + 5 Actively Managed Exchange Traded Fund ()",
        issuer: "EasyETFs",
        assetClass: "SA Equity",
        risk: "Medium-High",
        ter: 0.25,
        yield: 0.0,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of EasyETFs CPI + 5 Actively Managed Exchange Traded Fund ()."
    },
    {
        ticker: "EASY7",
        name: "EasyETFs CPI + 7 Actively Managed Exchange Traded Fund ()",
        issuer: "EasyETFs",
        assetClass: "SA Equity",
        risk: "Medium-High",
        ter: 0.25,
        yield: 0.0,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of EasyETFs CPI + 7 Actively Managed Exchange Traded Fund ()."
    },
    {
        ticker: "EASYAI",
        name: "EasyETFs AI World Actively Managed ETF",
        issuer: "EasyETFs",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 0.0,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of EasyETFs AI World Actively Managed ETF."
    },
    {
        ticker: "EASYBF",
        name: "EasyETFs Balanced Actively Managed ETF",
        issuer: "EasyETFs",
        assetClass: "SA Equity",
        risk: "Medium-High",
        ter: 0.25,
        yield: 3.6,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of EasyETFs Balanced Actively Managed ETF."
    },
    {
        ticker: "EASYGE",
        name: "EasyETFs Global Equity Actively Managed ETF",
        issuer: "EasyETFs",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 1.5,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of EasyETFs Global Equity Actively Managed ETF."
    },
    {
        ticker: "ETF500",
        name: "1NVEST S&P 500 Index Feeder ETF",
        issuer: "1nvest",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.28,
        yield: 1.1,
        inception: "2018-03-01",
        startPrice: 57.90,
        description: "1nvest"
    },
    {
        ticker: "ETF5IT",
        name: "1NVEST S&P 500 Info Tech Index Feeder ETF",
        issuer: "1nvest",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.35,
        yield: 0.7,
        inception: "2022-03-01",
        startPrice: 28.50,
        description: "Tracks the S&P 500 Information Technology Index, offering concentrated exposure to US tech titans like Microsoft, Apple, and Nvidia."
    },
    {
        ticker: "ETFBND",
        name: "1NVEST SA Bond ETF",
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
        ticker: "ETFEMA",
        name: "1NVEST MSCI EM Asia Index Feeder ETF",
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
        ticker: "ETFGGB",
        name: "1NVEST Global Government Bond Index Feeder ETF",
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
        ticker: "ETFGLD",
        name: "1nvest Gold",
        issuer: "1nvest",
        assetClass: "Commodities",
        risk: "Medium",
        ter: 0.35,
        yield: 0.0,
        inception: "2010-04-20",
        startPrice: 379.80,
        description: "1nvest"
    },
    {
        ticker: "ETFGRE",
        name: "1NVEST Global REIT Index Feeder ETF",
        issuer: "1nvest",
        assetClass: "Real Estate",
        risk: "Medium",
        ter: 0.25,
        yield: 4.1,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of 1NVEST Global REIT Index Feeder ETF."
    },
    {
        ticker: "ETFPLD",
        name: "1nvest Palladium",
        issuer: "1nvest",
        assetClass: "Commodities",
        risk: "High",
        ter: 0.35,
        yield: 0.0,
        inception: "2014-03-27",
        startPrice: 184.20,
        description: "1nvest"
    },
    {
        ticker: "ETFPLT",
        name: "1nvest Platinum",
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
        ticker: "ETFRHO",
        name: "1nvest Rhodium",
        issuer: "1nvest",
        assetClass: "Commodities",
        risk: "Medium-High",
        ter: 0.25,
        yield: 0.0,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of 1nvest Rhodium."
    },
    {
        ticker: "ETFSAB",
        name: "ETFSA Balanced Foundation Prescient AMETF ()",
        issuer: "Prescient",
        assetClass: "SA Equity",
        risk: "Medium-High",
        ter: 0.25,
        yield: 3.9,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of ETFSA Balanced Foundation Prescient AMETF ()."
    },
    {
        ticker: "ETFSAP",
        name: "1NVEST SA Property ETF",
        issuer: "1nvest",
        assetClass: "Real Estate",
        risk: "Medium",
        ter: 0.25,
        yield: 8.1,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of 1NVEST SA Property ETF."
    },
    {
        ticker: "ETFSRI",
        name: "1NVEST MSCI World SRI Index Feeder ETF",
        issuer: "1nvest",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 1.3,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of 1NVEST MSCI World SRI Index Feeder ETF."
    },
    {
        ticker: "ETFSWX",
        name: "1nvest Capped SWIX ETF (A)",
        issuer: "1nvest",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.20,
        yield: 3.2,
        inception: "2016-08-01",
        startPrice: 13.80,
        description: "Tracks the FTSE/JSE Shareholder Weighted Top 40 Index, balancing mining/resources weights relative to standard JSE Top 40."
    },
    {
        ticker: "ETFT40",
        name: "1NVEST Top 40 ETF (A)",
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
        ticker: "ETFUSD",
        name: "1NVEST ICE US Treasury Short Bond Index Feeder ETF",
        issuer: "1nvest",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.30,
        yield: 4.8,
        inception: "2020-02-28",
        startPrice: 17.50,
        description: "Feeder fund tracking the ICE US Treasury Short Bond Index. Provides ultra-short US Treasury exposure, functioning primarily as a safe liquid Rand-hedge."
    },
    {
        ticker: "ETFWLD",
        name: "1NVEST MSCI World Index Feeder ETF",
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
        ticker: "FNB500",
        name: "FNB S&P 500 Feeder ETF",
        issuer: "FNB",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 1.3,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of FNB S&P 500 Feeder ETF."
    },
    {
        ticker: "FNBEMG",
        name: "FNB MSCI EM Feeder ETF",
        issuer: "FNB",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 2.4,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of FNB MSCI EM Feeder ETF."
    },
    {
        ticker: "FNBEQF",
        name: "FNB Global 1200 Equity Fund of Funds ETF",
        issuer: "FNB",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 1.6,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of FNB Global 1200 Equity Fund of Funds ETF."
    },
    {
        ticker: "FNBINF",
        name: "FNB Government Inflation Linked Bond ETF",
        issuer: "FNB",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 4.7,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of FNB Government Inflation Linked Bond ETF."
    },
    {
        ticker: "FNBMID",
        name: "FNB MidCap ETF",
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
        ticker: "FNBT40",
        name: "FNB Top40 ETF",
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
        ticker: "FNBWDM",
        name: "FNB MSCI World Feeder ETF",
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
        ticker: "GLD",
        name: "NewGold Issuer Ltd.",
        issuer: "Absa",
        assetClass: "Commodities",
        risk: "Medium",
        ter: 0.40,
        yield: 0.0,
        inception: "2004-11-03",
        startPrice: 234.20,
        description: "The largest and most liquid ETF in SA. Physically backed by institutional gold bullion stored in secure vaults. Acts as the ultimate hedge against market panic."
    },
    {
        ticker: "GLOBAL",
        name: "10X Total World Stock Feeder ETF",
        issuer: "10X",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.29,
        yield: 1.8,
        inception: "2018-05-17",
        startPrice: 17.15,
        description: "Formerly CoreShares Total World Stock ETF. Tracks the FTSE Global All Cap Index, spanning over 9,000 large, mid, and small-cap stocks across 49 countries."
    },
    {
        ticker: "GLODIV",
        name: "10X S&P Global Dividend Aristocrats ETF",
        issuer: "10X",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.35,
        yield: 4.1,
        inception: "2018-02-22",
        startPrice: 19.90,
        description: "Tracks S&P Global Dividend Aristocrats Index, focusing on global companies that have maintained or increased dividends for at least 10 consecutive years."
    },
    {
        ticker: "GLPROP",
        name: "10X S&P Global Property ETF",
        issuer: "10X",
        assetClass: "Real Estate",
        risk: "Medium",
        ter: 0.25,
        yield: 4.2,
        inception: "2021-06-30",
        startPrice: 47.40,
        description: "Tracks the index performance of 10X S&P Global Property ETF."
    },
    {
        ticker: "INCOME",
        name: "10X Income Actively Managed ETF",
        issuer: "10X",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 8.9,
        inception: "2021-06-30",
        startPrice: 10.66,
        description: "Tracks the index performance of 10X Income Actively Managed ETF."
    },
    {
        ticker: "IVYAI",
        name: "Ivy EasyETFs AI Innovation Actively Managed ETF",
        issuer: "Ivy",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 0.0,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Ivy EasyETFs AI Innovation Actively Managed ETF."
    },
    {
        ticker: "NGPLD",
        name: "NewGold Palladium Debentures",
        issuer: "Absa",
        assetClass: "Commodities",
        risk: "Medium-High",
        ter: 0.25,
        yield: 0.0,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of NewGold Palladium Debentures."
    },
    {
        ticker: "NGPLT",
        name: "NewGold Platinum Debentures",
        issuer: "Absa",
        assetClass: "Commodities",
        risk: "Medium-High",
        ter: 0.25,
        yield: 0.0,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of NewGold Platinum Debentures."
    },
    {
        ticker: "ORBIGG",
        name: "Oribi Global Growth Prescient AMETF ()",
        issuer: "Prescient",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 0.0,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Oribi Global Growth Prescient AMETF ()."
    },
    {
        ticker: "OYSTER",
        name: "ETFSA Oyster Global Balanced Prescient AMETF ()",
        issuer: "Prescient",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 2.8,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of ETFSA Oyster Global Balanced Prescient AMETF ()."
    },
    {
        ticker: "PANDA",
        name: "Prescient China Balanced Feeder Actively Managed ETF",
        issuer: "Prescient",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 2.2,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Prescient China Balanced Feeder Actively Managed ETF."
    },
    {
        ticker: "PBLNCD",
        name: "Prescient Balanced Feeder AMETF ()",
        issuer: "Prescient",
        assetClass: "SA Equity",
        risk: "Medium-High",
        ter: 0.25,
        yield: 3.7,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Prescient Balanced Feeder AMETF ()."
    },
    {
        ticker: "PCWGE",
        name: "Wealth Global Equity CoreSolutions AMETF ()",
        issuer: "Wealth",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 0.0,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Wealth Global Equity CoreSolutions AMETF ()."
    },
    {
        ticker: "PIPETF",
        name: "Prescient Income Provider Feeder Actively Managed ETF",
        issuer: "Prescient",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 8.6,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Prescient Income Provider Feeder Actively Managed ETF."
    },
    {
        ticker: "PMXINC",
        name: "PortfolioMetrix Active Income Prescient Actively Managed ETF",
        issuer: "Prescient",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 8.5,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of PortfolioMetrix Active Income Prescient Actively Managed ETF."
    },
    {
        ticker: "PREGIP",
        name: "Prescient Global Income Provider Feeder AMETF ()",
        issuer: "Prescient",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 5.8,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Prescient Global Income Provider Feeder AMETF ()."
    },
    {
        ticker: "RFFI",
        name: "RealFin Fixed Income AMETF ()",
        issuer: "RealFin",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 8.7,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of RealFin Fixed Income AMETF ()."
    },
    {
        ticker: "RWAGP",
        name: "Reitway Global Property Actively Managed Prescient ETF",
        issuer: "Prescient",
        assetClass: "Real Estate",
        risk: "Medium",
        ter: 0.25,
        yield: 4.8,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Reitway Global Property Actively Managed Prescient ETF."
    },
    {
        ticker: "RWDVF",
        name: "Reitway Global Property Diversified Prescient ETF",
        issuer: "Prescient",
        assetClass: "Real Estate",
        risk: "Medium",
        ter: 0.25,
        yield: 4.6,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Reitway Global Property Diversified Prescient ETF."
    },
    {
        ticker: "RWESG",
        name: "Reitway Global Property ESG Prescient ETF",
        issuer: "Prescient",
        assetClass: "Real Estate",
        risk: "Medium",
        ter: 0.25,
        yield: 4.4,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Reitway Global Property ESG Prescient ETF."
    },
    {
        ticker: "RWGPR",
        name: "Reitway Global Property Prescient ETF",
        issuer: "Prescient",
        assetClass: "Real Estate",
        risk: "Medium",
        ter: 0.25,
        yield: 4.5,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Reitway Global Property Prescient ETF."
    },
    {
        ticker: "RWINC",
        name: "REITWAY Global Property Income Prescient ETF",
        issuer: "Prescient",
        assetClass: "Real Estate",
        risk: "Medium",
        ter: 0.25,
        yield: 5.4,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of REITWAY Global Property Income Prescient ETF."
    },
    {
        ticker: "SAIA2",
        name: "Satrix Alsi Index Fund (A2)",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "Medium-High",
        ter: 0.25,
        yield: 3.6,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix Alsi Index Fund (A2)."
    },
    {
        ticker: "STX40",
        name: "Satrix 40 ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.10,
        yield: 3.4,
        inception: "2000-11-27",
        startPrice: 83.87,
        description: "Tracks the FTSE/JSE Top 40 Index, representing the largest 40 companies by market capitalisation listed on the JSE. A cornerstone of local equity portfolios."
    },
    {
        ticker: "STX500",
        name: "Satrix S&P 500 Feeder ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.25,
        yield: 1.3,
        inception: "2017-07-25",
        startPrice: 58.10,
        description: "A JSE-listed feeder fund investing directly into the S&P 500 ETF. Simple ZAR gateway to the United States economy."
    },
    {
        ticker: "STXACW",
        name: "Satrix MSCI ACWI Feeder ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 1.6,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix MSCI ACWI Feeder ETF."
    },
    {
        ticker: "STXCAP",
        name: "Satrix Capped All Share ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "Medium-High",
        ter: 0.25,
        yield: 3.5,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix Capped All Share ETF."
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
        description: "Tracks the MSCI China Index, supplying exposure to China"
    },
    {
        ticker: "STXDIV",
        name: "Satrix Divi Plus ETF (A)",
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
        ticker: "STXEME",
        name: "Satrix MSCI EM ESG Enhanced Feeder ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 2.3,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix MSCI EM ESG Enhanced Feeder ETF."
    },
    {
        ticker: "STXEMG",
        name: "Satrix MSCI Emerging Markets Feeder ETF",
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
        ticker: "STXESG",
        name: "Satrix MSCI World ESG Enhanced Feeder ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.40,
        yield: 2.8,
        inception: "2020-09-08",
        startPrice: 18.50,
        description: "Tracks JSE listed companies with enhanced environmental, social, and governance (ESG) profiles while filtering out heavy carbon and controversial weapon sectors."
    },
    {
        ticker: "STXEUR",
        name: "Satrix Stoxx Europe 600 Feeder ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 2.8,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix Stoxx Europe 600 Feeder ETF."
    },
    {
        ticker: "STXFIN",
        name: "Satrix FINI ETF (A)",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "High",
        ter: 0.43,
        yield: 4.8,
        inception: "2002-11-08",
        startPrice: 19.30,
        description: "Tracks the FTSE/JSE Capped Financial 15 Index. Features exposure to SA"
    },
    {
        ticker: "STXGBD",
        name: "Satrix Global Aggregate Bond Feeder ETF",
        issuer: "Satrix",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 3.8,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix Global Aggregate Bond Feeder ETF."
    },
    {
        ticker: "STXGLB",
        name: "Satrix Global Balanced Fund of Funds ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 2.6,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix Global Balanced Fund of Funds ETF."
    },
    {
        ticker: "STXGLP",
        name: "Satrix Global Property Feeder ETF",
        issuer: "Satrix",
        assetClass: "Real Estate",
        risk: "Medium",
        ter: 0.25,
        yield: 4.0,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix Global Property Feeder ETF."
    },
    {
        ticker: "STXGOV",
        name: "Satrix SA Bond Portfolio ETF",
        issuer: "Satrix",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 9.5,
        inception: "2020-02-28",
        startPrice: 86.80,
        description: "Invests in South African government bonds. Tracks the S&P South Africa Sovereign Bond 1+ Year Index for high-income yield."
    },
    {
        ticker: "STXGVI",
        name: "Satrix GOVI ETF",
        issuer: "Satrix",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 9.6,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix GOVI ETF."
    },
    {
        ticker: "STXID",
        name: "Satrix Inclusion and Diversity ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "Medium-High",
        ter: 0.25,
        yield: 3.2,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix Inclusion and Diversity ETF."
    },
    {
        ticker: "STXIFR",
        name: "Satrix Global Infrastructure Feeder ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 3.5,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix Global Infrastructure Feeder ETF."
    },
    {
        ticker: "STXILB",
        name: "Satrix ILBI ETF (A)",
        issuer: "Satrix",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 4.6,
        inception: "2019-09-08",
        startPrice: 62.40,
        description: "Tracks the FTSE/JSE Inflation-Linked Government Bond Index. Principal values and coupon distributions are adjusted for CPI, hedging inflation."
    },
    {
        ticker: "STXINC",
        name: "Satrix Income Actively Managed Feeder ETF",
        issuer: "Satrix",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 8.8,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix Income Actively Managed Feeder ETF."
    },
    {
        ticker: "STXIND",
        name: "Satrix Capped INDI ETF (A)",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "High",
        ter: 0.43,
        yield: 2.2,
        inception: "2002-11-08",
        startPrice: 98.40,
        description: "Tracks the FTSE/JSE Capped Industrial 25 Index. Highly concentrated in South Africa"
    },
    {
        ticker: "STXJGE",
        name: "Satrix JSE Global Equity ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 1.9,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix JSE Global Equity ETF."
    },
    {
        ticker: "STXJPN",
        name: "Satrix MSCI Japan Feeder ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 1.8,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix MSCI Japan Feeder ETF."
    },
    {
        ticker: "STXLVL",
        name: "Satrix Low Volatility ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "Medium-High",
        ter: 0.25,
        yield: 4.2,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix Low Volatility ETF."
    },
    {
        ticker: "STXMMT",
        name: "Satrix Momentum ETF (A)",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "Medium-High",
        ter: 0.25,
        yield: 2.8,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix Momentum ETF (A)."
    },
    {
        ticker: "STXNAM",
        name: "Satrix S&P Namibia Bond ETF",
        issuer: "Satrix",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 10.2,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix S&P Namibia Bond ETF."
    },
    {
        ticker: "STXNDA",
        name: "Satrix MSCI India Feeder ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 0.0,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix MSCI India Feeder ETF."
    },
    {
        ticker: "STXNDQ",
        name: "Satrix Nasdaq 100 ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.48,
        yield: 0.6,
        inception: "2018-09-25",
        startPrice: 110.00,
        description: "Tracks the Nasdaq 100 Index, representing the 100 largest non-financial US companies. Highly focused on technology and growth giants."
    },
    {
        ticker: "STXPRO",
        name: "Satrix Property ETF (A)",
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
        ticker: "STXQUA",
        name: "Satrix Quality South Africa ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.40,
        yield: 3.9,
        inception: "2017-09-22",
        startPrice: 8.50,
        description: "Tracks an index of SA companies scored on "
    },
    {
        ticker: "STXRAF",
        name: "Satrix RAFI 40 ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "Medium",
        ter: 0.38,
        yield: 3.8,
        inception: "2008-10-16",
        startPrice: 32.50,
        description: "Tracks the FTSE/JSE RAFI 40 Index, weighting JSE blue chips based on fundamental metrics (sales, dividends, book value)."
    },
    {
        ticker: "STXRES",
        name: "Satrix RESI ETF (A)",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "High",
        ter: 0.43,
        yield: 4.1,
        inception: "2002-11-08",
        startPrice: 48.70,
        description: "Tracks the FTSE/JSE Capped Resources 10 Index. Volatile exposure to SA"
    },
    {
        ticker: "STXSAI",
        name: "Satrix SA Income Actively Managed ETF",
        issuer: "Satrix",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 8.5,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix SA Income Actively Managed ETF."
    },
    {
        ticker: "STXSHA",
        name: "Satrix Shariah Top 40 ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "Medium-High",
        ter: 0.25,
        yield: 2.7,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix Shariah Top 40 ETF."
    },
    {
        ticker: "STXTRA",
        name: "Satrix TRACI 3 Month ETF",
        issuer: "Satrix",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.12,
        yield: 8.4,
        inception: "2015-11-20",
        startPrice: 10.40,
        description: "Tracks the Three-Month Asset Class Short-Term Interest Rate Index (TRACI). Offers cash-like yields and near-zero volatility, compounding steadily."
    },
    {
        ticker: "STXVEQ",
        name: "Satrix Value Equity ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        risk: "Medium-High",
        ter: 0.25,
        yield: 4.6,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix Value Equity ETF."
    },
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
        ticker: "STXWIS",
        name: "Satrix MSCI World Islamic Feeder ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 0.0,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Satrix MSCI World Islamic Feeder ETF."
    },
    {
        ticker: "SYFANG",
        name: "Sygnia Itrix FANG.AI Actively Managed ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 0.0,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Sygnia Itrix FANG.AI Actively Managed ETF."
    },
    {
        ticker: "SYG4IR",
        name: "Sygnia Itrix 4th Industrial Rev Glb Eqt Actively Managed ETF",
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
        ticker: "SYG500",
        name: "Sygnia Itrix S&P 500 ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.20,
        yield: 1.3,
        inception: "2017-10-30",
        startPrice: 58.50,
        description: "Invests directly in the 500 largest US companies listed on the S&P 500 index. Highly liquid, representing broad US corporate strength."
    },
    {
        ticker: "SYGCN",
        name: "Sygnia Itrix New China Sectors ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.51,
        yield: 0.8,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the S&P New China Sectors Index, providing focused exposure to Chinese consumer, healthcare, technology and service sectors."
    },
    {
        ticker: "SYGEMF",
        name: "Sygnia Itrix MSCI Emerging Markets 50 ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 2.2,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Sygnia Itrix MSCI Emerging Markets 50 ETF."
    },
    {
        ticker: "SYGESG",
        name: "Sygnia Itrix S&P Global 1200 ESG ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 1.4,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Sygnia Itrix S&P Global 1200 ESG ETF."
    },
    {
        ticker: "SYGEU",
        name: "Sygnia Itrix Euro stoxx 50 ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.48,
        yield: 2.8,
        inception: "2008-04-01",
        startPrice: 84.50,
        description: "Tracks the Euro Stoxx 50 Index, capturing the performance of Europe"
    },
    {
        ticker: "SYGH",
        name: "Sygnia Itrix Health Innovation Actively Managed ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.50,
        yield: 1.2,
        inception: "2020-10-22",
        startPrice: 12.30,
        description: "Tracks the Solactive Developed Markets Healthcare 150 Index, gathering global pharmaceuticals, biotechnology, and medical device giants."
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
        description: "Tracks the MSCI Japan Index, providing direct exposure to Japan"
    },
    {
        ticker: "SYGP",
        name: "Sygnia Itrix Global Property ETF",
        issuer: "Sygnia",
        assetClass: "Real Estate",
        risk: "Medium",
        ter: 0.43,
        yield: 6.2,
        inception: "2017-10-30",
        startPrice: 31.80,
        description: "Tracks the S&P Global Property 40 Index, representing a basket of 40 of the largest and most liquid global real estate corporations."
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
        ticker: "SYGUS",
        name: "Sygnia Itrix MSCI USA Index ETF",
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
        ticker: "SYGWD",
        name: "Sygnia Itrix MSCI World Index ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        risk: "Medium",
        ter: 0.43,
        yield: 1.3,
        inception: "2008-04-01",
        startPrice: 93.10,
        description: "One of SA"
    },
    {
        ticker: "TBIGTF",
        name: "AMETF TBI Global Targeted Yield UCITS Fund",
        issuer: "TBI",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 0.0,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of AMETF TBI Global Targeted Yield UCITS Fund."
    },
    {
        ticker: "TBIMAI",
        name: "AMETF TBI Global Multi-Asset Income Fund",
        issuer: "TBI",
        assetClass: "Fixed Income",
        risk: "Low",
        ter: 0.25,
        yield: 0.0,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of AMETF TBI Global Multi-Asset Income Fund."
    },
    {
        ticker: "VUNGLE",
        name: "Vunani Global Equity Prescient Feeder AMETF ()",
        issuer: "Prescient",
        assetClass: "Global Equity",
        risk: "High",
        ter: 0.25,
        yield: 1.5,
        inception: "2021-06-30",
        startPrice: 50.00,
        description: "Tracks the index performance of Vunani Global Equity Prescient Feeder AMETF ()."
    },
    {
        ticker: "WNXT40",
        name: "10X Wealth Next 40 Equal Weighted ETF",
        issuer: "10X",
        assetClass: "SA Equity",
        risk: "Medium-High",
        ter: 0.25,
        yield: 2.8,
        inception: "2021-06-30",
        startPrice: 12.25,
        description: "Tracks the index performance of 10X Wealth Next 40 Equal Weighted ETF."
    },
    {
        ticker: "WTOP20",
        name: "10X Wealth Top 20 Capped ETF",
        issuer: "10X",
        assetClass: "SA Equity",
        risk: "Medium-High",
        ter: 0.25,
        yield: 3.2,
        inception: "2021-06-30",
        startPrice: 14.45,
        description: "Tracks the index performance of 10X Wealth Top 20 Capped ETF."
    }
];

if (typeof window !== "undefined") {
    window.etfs = etfs;
}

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

// Generate price series over trading days for each ETF (capping recent IPOs under 250d)
function generatePriceHistory(etf) {
    const recentIpoDays = {
        "27FGMF": 200,
        "10XINC": 140,
        "SYGUSV": 105,
        "INCOME": 140,
        "SYGUS": 105
    };
    const days = recentIpoDays[etf.ticker] !== undefined ? recentIpoDays[etf.ticker] : 750;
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
        } else if (etf.ticker.includes("CHN") || etf.ticker.includes("CN")) {
            annualGrowth = -0.2048; // Realistic MSCI China / New China Sectors drawdown (-20.48%)
            annualVolatility = 0.24;
        } else if (etf.ticker.includes("INDY") || etf.ticker.includes("EM")) {
            annualGrowth = 0.08;
            annualVolatility = 0.18;
        } else {
            annualGrowth = 0.14;
            annualVolatility = 0.15;
        }
    } else if (etf.assetClass === "Real Estate") {
        annualGrowth = 0.03;
        annualVolatility = 0.18;
    } else if (etf.assetClass === "Fixed Income") {
        if (etf.ticker.includes("STXTRA")) {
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
    
    // Calibrate 1Y return to match real JSE ETF database performance exactly
    const realDbTarget1YReturns = {
        // China Equities (real drawdown ~ -16.8% to -20.5%)
        "SYGCN": -0.2048,
        "STXCHN": -0.1685,
        // S&P 500 family (consistent ~ +15.5% to +16.2%)
        "SYG500": 0.1569,
        "CSP500": 0.1620,
        "STX500": 0.1605,
        "FNB500": 0.1580,
        "ETF500": 0.1570,
        // JSE Top 40 family (consistent ~ +5.3% to +5.6%)
        "STX40": 0.0551,
        "ETFT40": 0.0540,
        "FNBT40": 0.0550,
        "SYGT40": 0.0545,
        "WNXT40": 0.0510,
        // Fixed Income, Cash & Inflation-Linked Bonds
        "STXTRA": 0.0742,
        "STXILB": 0.1373,
        "FNBINF": 0.1361,
        "ETFBND": 0.0985,
        "STXGVI": 0.0945,
        "NFGOVI": 0.0920,
        "AMPSTI": 0.0965,
        // Global all-world equity
        "STXWDM": 0.1885,
        "ETFWLD": 0.1890,
        "SYGWLD": 0.1875,
        "ETFSRI": 0.1880,
        "STXWIS": 0.1840,
        // Global Emerging Markets
        "SYGEMF": 0.2939,
        "FNBEMG": 0.1841,
        "STXEMG": 0.1820,
        "STXEME": 0.1810,
        "ETFEMA": 0.1450,
        "COGEM": 0.1701,
        // Commodities & Sectors
        "GLD": 0.0428,
        "ETFGLD": 0.0428,
        "ETFRHO": 0.1811,
        "STXRES": 0.1576,
        "STXFIN": 0.2062,
        "STXID": 0.2062,
        "STXRAF": 0.1425,
        "CSPROP": 0.1085,
        "STXPRO": 0.1086,
        "ETFSAP": 0.1188,
        "STXDIV": 0.0806,
        "27FGMF": 0.2659,
        "IVYAI": 0.2183,
        "SYG4IR": 0.1950,
        "STXNDQ": 0.2480,
        "STXIFR": 0.1420
    };

    if (realDbTarget1YReturns[etf.ticker] !== undefined && prices.length >= 250) {
        const targetRate = realDbTarget1YReturns[etf.ticker];
        const p250 = prices[prices.length - 250];
        const targetCurrent = p250 * (1 + targetRate);
        const startIdx = prices.length - 249;
        const rawEnd = prices[prices.length - 1];
        const totalRatio = targetCurrent / (rawEnd || 1);
        const totalSteps = prices.length - startIdx;
        for (let i = startIdx; i < prices.length; i++) {
            const step = i - startIdx + 1;
            const tilt = Math.pow(totalRatio, step / totalSteps);
            prices[i] = parseFloat((prices[i] * tilt).toFixed(2));
        }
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
        if (etf.ticker.includes("STXTRA")) {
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
        if (etf.ticker.includes("STXTRA")) {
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
    
    // Generate ISO trading dates ending at anchor date (2026-09-04)
    const historyLen = etf.history.length;
    const anchorTime = new Date("2026-09-04").getTime();
    const DAY_MS = 86400000;
    const dates = [];
    let ts = anchorTime;
    while (dates.length < historyLen) {
        const d = new Date(ts);
        const day = d.getUTCDay();
        if (day !== 0 && day !== 6) {
            const y = d.getUTCFullYear();
            const m = String(d.getUTCMonth() + 1).padStart(2, '0');
            const dd = String(d.getUTCDate()).padStart(2, '0');
            dates.push(`${y}-${m}-${dd}`);
        }
        ts -= DAY_MS;
    }
    etf.historyDates = dates.reverse();

    // Historical performance helpers
    const current = etf.history[etf.history.length - 1];
    const d30 = etf.history[etf.history.length - 21] || etf.history[0];
    const d90 = etf.history[etf.history.length - 63] || etf.history[0];
    const d180 = etf.history[etf.history.length - 126] || etf.history[0];
    const d250 = etf.history[etf.history.length - 250] || etf.history[0];
    
    etf.r30 = parseFloat(((current - d30) / d30 * 100).toFixed(2));
    etf.r90 = parseFloat(((current - d90) / d90 * 100).toFixed(2));
    etf.r180 = parseFloat(((current - d180) / d180 * 100).toFixed(2));
    
    // Calculate exact YTD return from start of 2026
    const startOfYearIdx = etf.historyDates.findIndex(d => d >= "2026-01-01");
    if (startOfYearIdx !== -1 && startOfYearIdx < etf.history.length) {
        const pStartOfYear = etf.history[startOfYearIdx];
        etf.rYtd = parseFloat(((current - pStartOfYear) / pStartOfYear * 100).toFixed(2));
    } else {
        const ytdIdx = Math.max(0, etf.history.length - 172);
        const pYtd = etf.history[ytdIdx];
        etf.rYtd = parseFloat(((current - pYtd) / pYtd * 100).toFixed(2));
    }

    if (etf.history.length >= 250) {
        const d250 = etf.history[etf.history.length - 250];
        etf.r250 = parseFloat(((current - d250) / d250 * 100).toFixed(2));
    } else {
        etf.r250 = null;
    }
    if (etf.history.length >= 750) {
        const d750 = etf.history[etf.history.length - 750];
        etf.r750 = parseFloat(((current - d750) / d750 * 100).toFixed(2));
    } else {
        etf.r750 = null;
    }

    // Daily trading volume and turnover (calibrated realistically)
    const basePrice = (etf.startPrice || current || 50.0);
    let hash = 0;
    const key = etf.ticker || "";
    for (let i = 0; i < key.length; i++) {
        hash = ((hash << 5) - hash) + key.charCodeAt(i);
        hash |= 0;
    }
    const seed = Math.abs(hash) / 2147483647;
    const aum = Math.round(150 + seed * 8500); // ZAR Millions

    const KNOWN_VOLUMES = {
        "STX40":  452000,
        "SYG500": 185000,
        "SYG4IR": 120000,
        "STXRES": 310000,
        "STXIND": 190000,
        "STXGVI": 240000,
        "GLD":    95000,
        "STXDIV": 140000,
        "STXTRA": 88000,
        "STXWDM": 110000,
        "STXEMG": 75000,
        "NFTRCI": 62000,
        "CSP500": 215000,
        "STX500": 260000,
        "SYGEU":  85000,
        "SYGEMF": 92000,
        "IVYAI":  78000,
        "STXFIN": 165000,
        "ETFRHO": 45000,
        "STXRAF": 115000,
        "FNBEMG": 65000,
        "STXID":  135000
    };

    let vol;
    let turnoverZar;
    if (KNOWN_VOLUMES[etf.ticker]) {
        vol = KNOWN_VOLUMES[etf.ticker];
        turnoverZar = Math.round(vol * basePrice);
    } else {
        turnoverZar = Math.round(aum * (0.003 + seed * 0.007) * 1000000);
        vol = Math.max(1500, Math.round(turnoverZar / basePrice));
    }

    etf.volume = vol;
    etf.dailyVolume = vol;
    etf.dailyVolumeZar = turnoverZar;
    etf.adtvZar = turnoverZar;
    etf.aum = aum;
    etf.aumZarMillions = aum;
});

// Universal Volume Formatters
function formatVolume(val) {
    if (val === null || val === undefined || isNaN(val)) return "—";
    const num = Number(val);
    if (num >= 1000000) return (num / 1000000).toFixed(2) + "M";
    if (num >= 1000) return (num / 1000).toFixed(1) + "K";
    return num.toLocaleString("en-ZA");
}

function formatVolumeZar(val) {
    if (val === null || val === undefined || isNaN(val)) return "—";
    const num = Number(val);
    if (num >= 1000000000) return "R" + (num / 1000000000).toFixed(2) + "B";
    if (num >= 1000000) return "R" + (num / 1000000).toFixed(1) + "M";
    if (num >= 1000) return "R" + (num / 1000).toFixed(0) + "K";
    return "R" + num.toLocaleString("en-ZA");
}

if (typeof window !== "undefined") {
    window.formatVolume = window.formatVolume || formatVolume;
    window.formatVolumeZar = window.formatVolumeZar || formatVolumeZar;
}

// Predefined investment portfolios
var portfolios = [
    {
        id: "aggressive",
        name: "Aggressive Portfolio",
        tagline: "High-Alpha Growth & Disruptors",
        risk: "High",
        description: "Optimised for aggressive wealth compounding. Heavily exposes capital to emerging market equities (SYGEMF, 27FGMF), artificial intelligence innovators (IVYAI), financial sector momentum (STXFIN), and rhodium bullion (ETFRHO).",
        rationale: "Built for aggressive multi-decade wealth compounding. Allocates 45% to high-compounding emerging market growth and multi-factor equities, 20% to AI and next-generation tech, 20% to domestic financial leaders, and 15% to rhodium bullion as an explosive precious metal alpha generator with zero drag from fixed income.",
        allocations: {
            "SYGEMF": 25, // 25% Sygnia Emerging Markets 50 (29.4% 1Y return)
            "27FGMF": 20, // 20% 27four Global Multi-Factor (26.6% 1Y return)
            "IVYAI": 20,  // 20% Sygnia / Ivy AI & Next-Gen Innovation (21.8% 1Y return)
            "STXFIN": 20, // 20% Satrix FINI 15 Financial Leaders (20.6% 1Y return)
            "ETFRHO": 15  // 15% 10X Rhodium Bullion Precious Alpha (18.1% 1Y return)
        }
    },
    {
        id: "growth",
        name: "Growth Portfolio",
        tagline: "Wealth Accumulator",
        risk: "Medium-High",
        description: "A premier balanced growth portfolio combining broad market equity (STXID) and emerging market leaders (FNBEMG) with high-beta resources (STXRES), fundamental RAFI indexing (STXRAF), and physical gold (GLD).",
        rationale: "The Growth blueprint achieves steady capital growth by blending emerging market diversification with domestic corporate earnings and resource momentum. 15% in gold dampens equity corrections while maintaining high growth participation.",
        allocations: {
            "STXID": 25,  // 25% Satrix Inclusion & Diversity Broad Equity (20.6% 1Y return)
            "FNBEMG": 25, // 25% FNB MSCI Emerging Markets Feeder (18.4% 1Y return)
            "STXRES": 20, // 20% Satrix RESI High-Beta Resources (15.8% 1Y return)
            "STXRAF": 15, // 15% Satrix RAFI 40 Fundamental Index (14.3% 1Y return)
            "GLD": 15     // 15% NewGold Bullion Volatility Damper & Hedge (4.3% 1Y return)
        }
    },
    {
        id: "stable",
        name: "Stable Portfolio",
        tagline: "Capital Preserver",
        risk: "Low-Medium",
        description: "Prioritizes capital preservation, high purchasing-power defense, and low drawdown risk. Heavily weighted in SA inflation-linked sovereign bonds (STXILB, FNBINF), cash money markets (STXTRA), with blue-chip equity (STX40) and gold (GLD).",
        rationale: "Engineered for defensive capital storage and low drawdown risk. High allocation to inflation-linked sovereign notes protects against CPI shocks, while TRACI cash provides liquidity and steady yield.",
        allocations: {
            "STXILB": 30, // 30% Satrix Inflation-Linked Sovereign Bonds (13.7% 1Y return, CPI protection)
            "FNBINF": 25, // 25% FNB Inflation-Linked Bond Index (13.6% 1Y return)
            "STXTRA": 25, // 25% Satrix TRACI 3-Month Cash Yield (7.4% 1Y return, 8.2% yield)
            "GLD": 10,    // 10% NewGold Bullion Crisis Reserve Hedge (4.3% 1Y return)
            "STX40": 10   // 10% Satrix 40 Defensive Blue Chips (5.5% 1Y return)
        }
    },
    {
        id: "income",
        name: "Income Generating",
        tagline: "Dividend Machine",
        risk: "Medium",
        description: "Formulated for high regular cash distributions. Spreads capital across premier SA property REITs (CSPROP, STXPRO, ETFSAP), liquid cash money market yield (STXTRA), and dividend aristocrats (STXDIV).",
        rationale: "Tailored for income-focused investors requiring dependable cash distributions. Maximizes dividend yield across premier listed property REITs with a solid cash reserve buffer.",
        allocations: {
            "CSPROP": 25, // 25% 10X SA Property Income ETF (10.9% 1Y return, 8.4% yield)
            "STXPRO": 25, // 25% Satrix Property ETF REITs (10.9% 1Y return, 7.9% yield)
            "ETFSAP": 20, // 20% 10X Yield Focus Property (11.9% 1Y return)
            "STXDIV": 15, // 15% Satrix Divi Plus Dividend Aristocrats (8.1% 1Y return, 6.8% yield)
            "STXTRA": 15  // 15% Satrix TRACI Cash Cushion (7.4% 1Y return, 8.2% yield)
        }
    }
];

if (typeof window !== "undefined") {
    window.portfolios = portfolios;
}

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

