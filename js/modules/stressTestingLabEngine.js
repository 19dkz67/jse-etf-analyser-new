/**
 * js/modules/stressTestingLabEngine.js
 * JSE ETF Analyzer — Advanced Scenario & Stress Testing Laboratory Engine
 *
 * Pure, deterministic multi-factor stress testing engine covering 7 scenario families:
 *   1. Rand FX Scenarios (ZAR appreciates/depreciates 5%, 10%, 15%)
 *   2. SARB Interest Rate Scenarios (+1%, +2%, +3% hikes; -1%, -2%, -3% cuts)
 *   3. Inflation Scenarios (CPI increases to 6%, 8%, 10%; moderates to 3%, 4% with real return)
 *   4. Equity Market Scenarios (SA -10/-20/-30%, Global -10/-20/-30%, Tech correction, EM sell-off)
 *   5. Commodity Scenarios (Gold +15%/-15%, Platinum & PGM commodities rally/slump)
 *   6. Configurable Historical Stress Scenarios (2008 GFC, 2020 COVID-19, 2022 Inflation/Rate shock, ZAR depreciation episodes)
 *   7. Custom Combined Multi-Shock Scenarios
 *
 * Outputs:
 *   - Estimated portfolio value after scenario, Rand P&L, % gain/loss, Real Return vs CPI
 *   - Individual ETF contribution, Asset-class contribution, Multi-factor Risk Attribution
 *   - Unchanged baseline comparison & Side-by-side multi-scenario comparison
 *   - Explicit Provenance tags distinguishing Historical Observations vs Hypothetical Model Estimates
 */

import { getCanonicalEtf, getAllCanonicalEtfs } from "../core/canonicalUniverse.js";
import { state } from "../core/state.js";

export const BASELINE_SA_CPI_PCT = 4.5;

export const STRESS_LAB_CATEGORIES = [
    { id: "rand",        label: "1. Rand FX",           icon: "dollar-sign" },
    { id: "rates",       label: "2. Interest Rates",    icon: "percent" },
    { id: "inflation",   label: "3. Inflation",         icon: "flame" },
    { id: "equity",      label: "4. Equity Markets",    icon: "trending-down" },
    { id: "commodities", label: "5. Commodities",       icon: "gem" },
    { id: "historical",  label: "6. Historical Crises", icon: "history" },
    { id: "custom",      label: "7. Custom Combined",   icon: "sliders" }
];

// ─── COMPLETE 7-CATEGORY SCENARIO CATALOG ────────────────────────────────────

export const STRESS_LAB_SCENARIOS = [
    // 1. RAND SCENARIOS (ZAR appreciates 5/10/15%, depreciates 5/10/15%)
    {
        id: "zar_app_5", category: "rand", name: "ZAR Appreciates +5%", observationType: "HYPOTHETICAL_MODEL",
        badge: "Rand Strength",
        description: "South African Rand strengthens 5% against major hard currencies (USD/EUR/GBP).",
        assumptions: "Offshore FX assets translate -4.76% in ZAR; JSE Rand-hedge offshore earnings carry 0.65x FX sensitivity; SA domestic bonds & financials see modest +1.2% inflow tailwind.",
        factors: { zarMovePct: +5, sarbRateBps: 0, cpiRatePct: BASELINE_SA_CPI_PCT, saEquityShockPct: +1.5, globalEquityShockPct: 0, techShockPct: 0, emShockPct: 0, goldShockPct: 0, pgmCommodityShockPct: 0 }
    },
    {
        id: "zar_app_10", category: "rand", name: "ZAR Appreciates +10%", observationType: "HYPOTHETICAL_MODEL",
        badge: "Rand Strength",
        description: "Strong foreign inflows drive a 10% Rand appreciation against USD, EUR and GBP.",
        assumptions: "Direct foreign-currency ETFs lose -9.09% on ZAR translation; JSE Rand-hedges carry 0.65x FX translation drag; SA domestic equities (+3%) and bonds (+2.5%) benefit from lower inflation expectations.",
        factors: { zarMovePct: +10, sarbRateBps: -25, cpiRatePct: 4.0, saEquityShockPct: +3.0, globalEquityShockPct: 0, techShockPct: 0, emShockPct: 0, goldShockPct: 0, pgmCommodityShockPct: 0 }
    },
    {
        id: "zar_app_15", category: "rand", name: "ZAR Appreciates +15%", observationType: "HYPOTHETICAL_MODEL",
        badge: "Strong Rand Rally",
        description: "Major domestic reform and risk-on inflows drive a 15% Rand rally.",
        assumptions: "Direct offshore assets translate -13.04% in ZAR; JSE Rand-hedges experience 0.65x FX drag; domestic SA equities (+5%), SA bonds (+4.5%) and property (+5.5%) rally on lower yields.",
        factors: { zarMovePct: +15, sarbRateBps: -50, cpiRatePct: 3.8, saEquityShockPct: +5.0, globalEquityShockPct: 0, techShockPct: 0, emShockPct: 0, goldShockPct: 0, pgmCommodityShockPct: 0 }
    },
    {
        id: "zar_dep_5", category: "rand", name: "ZAR Depreciates -5%", observationType: "HYPOTHETICAL_MODEL",
        badge: "Rand Weakness",
        description: "South African Rand weakens 5% against hard currencies.",
        assumptions: "Direct offshore ETFs gain +5.0% in ZAR translation; JSE Rand-hedges gain ~+3.25% FX cushion; domestic bonds soften slightly (-1.5%).",
        factors: { zarMovePct: -5, sarbRateBps: +25, cpiRatePct: 4.9, saEquityShockPct: -1.0, globalEquityShockPct: 0, techShockPct: 0, emShockPct: 0, goldShockPct: 0, pgmCommodityShockPct: 0 }
    },
    {
        id: "zar_dep_10", category: "rand", name: "ZAR Depreciates -10%", observationType: "HYPOTHETICAL_MODEL",
        badge: "Rand Weakness",
        description: "Fiscal risk or USD strength triggers a 10% Rand depreciation.",
        assumptions: "Direct offshore ETFs translate +10.0% in ZAR; JSE Rand-hedges cushion local equities (0.65x FX beta); SA bonds (-3.5%) and SA property (-4%) soften on higher sovereign risk premia.",
        factors: { zarMovePct: -10, sarbRateBps: +50, cpiRatePct: 5.5, saEquityShockPct: -2.5, globalEquityShockPct: 0, techShockPct: 0, emShockPct: 0, goldShockPct: 0, pgmCommodityShockPct: 0 }
    },
    {
        id: "zar_dep_15", category: "rand", name: "ZAR Depreciates -15%", observationType: "HYPOTHETICAL_MODEL",
        badge: "Severe Rand Sell-Off",
        description: "Acute risk-off shock triggers a 15% Rand depreciation (e.g. R18.00 → R20.70).",
        assumptions: "Direct foreign-currency ETFs and USD Gold gain +15% ZAR translation; JSE Rand-hedges receive 0.65x FX cushion; SA bonds (-6%) and SA property (-8%) re-rate lower on sovereign spread widening.",
        factors: { zarMovePct: -15, sarbRateBps: +100, cpiRatePct: 6.2, saEquityShockPct: -4.0, globalEquityShockPct: 0, techShockPct: 0, emShockPct: 0, goldShockPct: 0, pgmCommodityShockPct: 0 }
    },

    // 2. INTEREST RATE SCENARIOS (SARB +1%, +2%, +3%; -1%, -2%, -3%)
    {
        id: "sarb_hike_100", category: "rates", name: "SARB Hikes Rates +1% (+100 bps)", observationType: "HYPOTHETICAL_MODEL",
        badge: "Monetary Tightening",
        description: "SARB Monetary Policy Committee raises the repo rate by 100 bps to curb inflation.",
        assumptions: "SA nominal bonds fall ~-5.5% (modified duration ~5.5–6.5Y); SA REITs/Property -7%; SA equities -4%; Money market/cash gains +1% yield carry.",
        factors: { zarMovePct: +1.5, sarbRateBps: +100, cpiRatePct: 5.2, saEquityShockPct: -2.0, globalEquityShockPct: -1.0, techShockPct: 0, emShockPct: 0, goldShockPct: -1.0, pgmCommodityShockPct: 0 }
    },
    {
        id: "sarb_hike_200", category: "rates", name: "SARB Hikes Rates +2% (+200 bps)", observationType: "HYPOTHETICAL_MODEL",
        badge: "Aggressive Tightening",
        description: "SARB hikes repo rates by 200 bps amid sticky inflation and global central bank tightening.",
        assumptions: "Nominal SA bonds suffer ~-11% duration loss; SA listed property drops ~-14%; SA equity multiples compress ~-8% while cash/TRACI earns higher interest.",
        factors: { zarMovePct: +2.0, sarbRateBps: +200, cpiRatePct: 6.0, saEquityShockPct: -4.0, globalEquityShockPct: -3.0, techShockPct: -4.0, emShockPct: 0, goldShockPct: -2.0, pgmCommodityShockPct: 0 }
    },
    {
        id: "sarb_hike_300", category: "rates", name: "SARB Hikes Rates +3% (+300 bps)", observationType: "HYPOTHETICAL_MODEL",
        badge: "Severe Rate Shock",
        description: "Emergency 300 bps SARB tightening cycle sharply increases domestic cost of capital.",
        assumptions: "Long-duration SA bonds lose ~-16%; listed property falls ~-21% on refinancing/cap-rate pressure; SA equities decline ~-12%; cash buffers positively.",
        factors: { zarMovePct: +2.5, sarbRateBps: +300, cpiRatePct: 7.0, saEquityShockPct: -6.5, globalEquityShockPct: -4.0, techShockPct: -6.0, emShockPct: 0, goldShockPct: -3.0, pgmCommodityShockPct: 0 }
    },
    {
        id: "sarb_cut_100", category: "rates", name: "SARB Cuts Rates -1% (-100 bps)", observationType: "HYPOTHETICAL_MODEL",
        badge: "Monetary Easing",
        description: "SARB lowers the repo rate by 100 bps as inflation anchors near midpoint.",
        assumptions: "SA nominal bonds rally ~+5.5% on duration expansion; SA listed property gains ~+7%; SA domestic equities expand ~+4.5%.",
        factors: { zarMovePct: -1.0, sarbRateBps: -100, cpiRatePct: 4.2, saEquityShockPct: +2.0, globalEquityShockPct: +1.0, techShockPct: 0, emShockPct: 0, goldShockPct: +1.5, pgmCommodityShockPct: 0 }
    },
    {
        id: "sarb_cut_200", category: "rates", name: "SARB Cuts Rates -2% (-200 bps)", observationType: "HYPOTHETICAL_MODEL",
        badge: "Rate-Cutting Cycle",
        description: "Substantial 200 bps SARB easing cycle lowers financing costs and boosts domestic valuation multiples.",
        assumptions: "SA nominal bonds rally ~+11%; SA property/REITs surge ~+14%; domestic equities gain ~+9%; modest Rand softening (-2%) adds slight offshore cushion.",
        factors: { zarMovePct: -2.0, sarbRateBps: -200, cpiRatePct: 3.9, saEquityShockPct: +4.0, globalEquityShockPct: +2.5, techShockPct: +2.0, emShockPct: 0, goldShockPct: +3.0, pgmCommodityShockPct: 0 }
    },
    {
        id: "sarb_cut_300", category: "rates", name: "SARB Cuts Rates -3% (-300 bps)", observationType: "HYPOTHETICAL_MODEL",
        badge: "Deep Easing Cycle",
        description: "Aggressive 300 bps policy rate reduction stimulates credit, property, and sovereign bonds.",
        assumptions: "SA nominal bonds rally ~+16%; SA property jumps ~+20%; SA equities gain ~+12%; Rand softens -3.5% on narrower carry spread.",
        factors: { zarMovePct: -3.5, sarbRateBps: -300, cpiRatePct: 3.6, saEquityShockPct: +5.5, globalEquityShockPct: +3.0, techShockPct: +3.0, emShockPct: 0, goldShockPct: +4.5, pgmCommodityShockPct: 0 }
    },

    // 3. INFLATION SCENARIOS (CPI 6%, 8%, 10% and 4%, 3% with Real Return calculations)
    {
        id: "cpi_6", category: "inflation", name: "Inflation Rises to 6% CPI", observationType: "HYPOTHETICAL_MODEL",
        badge: "Upper Target Band",
        description: "SA CPI breaches the top of the SARB 3–6% target band, eroding real fixed-income cashflows.",
        assumptions: "Real return = (1 + nominal) / (1 + 6%) − 1. Nominal bonds lose -4%; Inflation-linked bonds (ILBs) & Gold hedge purchasing power (+3% to +5%); equities see mild nominal compression.",
        factors: { zarMovePct: -3.0, sarbRateBps: +75, cpiRatePct: 6.0, saEquityShockPct: -2.0, globalEquityShockPct: -2.0, techShockPct: -2.0, emShockPct: 0, goldShockPct: +5.0, pgmCommodityShockPct: +4.0 }
    },
    {
        id: "cpi_8", category: "inflation", name: "Inflation Surges to 8% CPI", observationType: "HYPOTHETICAL_MODEL",
        badge: "High Inflation Regime",
        description: "Supply shocks push SA inflation to 8%, forcing tighter monetary policy and compressing real returns.",
        assumptions: "Real return deflated by 8.0% CPI. Nominal bonds decline ~-9.5%, property -10%, equities -6%; ILBs (+5%) and Gold (+12%) protect real purchasing power.",
        factors: { zarMovePct: -6.0, sarbRateBps: +175, cpiRatePct: 8.0, saEquityShockPct: -4.5, globalEquityShockPct: -5.0, techShockPct: -6.0, emShockPct: 0, goldShockPct: +12.0, pgmCommodityShockPct: +9.0 }
    },
    {
        id: "cpi_10", category: "inflation", name: "Stagflation Spike: 10% CPI", observationType: "HYPOTHETICAL_MODEL",
        badge: "Severe Inflation Shock",
        description: "Double-digit 10% inflation severely erodes nominal cash and bond purchasing power.",
        assumptions: "Real return deflated by 10.0% CPI. Nominal bonds lose ~-14%, property -16%, equities -9%; Gold (+18%), ILBs (+7.5%), and commodities outperform in real terms.",
        factors: { zarMovePct: -10.0, sarbRateBps: +250, cpiRatePct: 10.0, saEquityShockPct: -7.0, globalEquityShockPct: -8.0, techShockPct: -10.0, emShockPct: -5.0, goldShockPct: +18.0, pgmCommodityShockPct: +12.0 }
    },
    {
        id: "cpi_4", category: "inflation", name: "Inflation Moderates to 4% CPI", observationType: "HYPOTHETICAL_MODEL",
        badge: "Benign Disinflation",
        description: "Inflation moderates smoothly to 4.0%, supporting real returns and lower sovereign yields.",
        assumptions: "Real return deflated by 4.0% CPI. Nominal bonds (+5%), property (+6%), and equities (+5%) benefit from gentle rate relief.",
        factors: { zarMovePct: +2.0, sarbRateBps: -75, cpiRatePct: 4.0, saEquityShockPct: +4.0, globalEquityShockPct: +4.0, techShockPct: +3.0, emShockPct: 0, goldShockPct: +1.0, pgmCommodityShockPct: +2.0 }
    },
    {
        id: "cpi_3", category: "inflation", name: "Low Inflation Regime: 3% CPI", observationType: "HYPOTHETICAL_MODEL",
        badge: "Anchored Disinflation",
        description: "CPI falls to the 3.0% lower SARB target anchor, boosting real bond yields and valuation multiples.",
        assumptions: "Real return deflated by 3.0% CPI. Nominal bonds (+8.5%), property (+9%), and equities (+7%) rally strongly in real terms; ILB inflation accruals moderate.",
        factors: { zarMovePct: +4.0, sarbRateBps: -125, cpiRatePct: 3.0, saEquityShockPct: +6.0, globalEquityShockPct: +5.5, techShockPct: +4.0, emShockPct: 0, goldShockPct: -1.0, pgmCommodityShockPct: +1.0 }
    },

    // 4. EQUITY MARKET SCENARIOS
    {
        id: "sa_eq_drop_10", category: "equity", name: "SA Equity Correction (-10%)", observationType: "HYPOTHETICAL_MODEL",
        badge: "Domestic Pullback",
        description: "Standard 10% pullback across JSE domestic equities.",
        assumptions: "SA Equities: -10%; SA Property: -6%; SA Bonds: -1.5%; Global Equities largely unaffected (-1%); Gold: +2%.",
        factors: { zarMovePct: -2.0, sarbRateBps: 0, cpiRatePct: BASELINE_SA_CPI_PCT, saEquityShockPct: -10.0, globalEquityShockPct: -1.0, techShockPct: 0, emShockPct: 0, goldShockPct: +2.0, pgmCommodityShockPct: -3.0 }
    },
    {
        id: "sa_eq_drop_20", category: "equity", name: "SA Equity Bear Market (-20%)", observationType: "HYPOTHETICAL_MODEL",
        badge: "Domestic Bear Market",
        description: "Domestic growth contraction triggers a 20% decline in JSE equities.",
        assumptions: "SA Equities: -20%; SA Property: -14%; SA Bonds: -5%; ZAR softens -5% cushioning offshore funds; Gold: +5%.",
        factors: { zarMovePct: -5.0, sarbRateBps: +50, cpiRatePct: 5.2, saEquityShockPct: -20.0, globalEquityShockPct: -2.0, techShockPct: 0, emShockPct: -4.0, goldShockPct: +5.0, pgmCommodityShockPct: -8.0 }
    },
    {
        id: "sa_eq_drop_30", category: "equity", name: "SA Equity Crash (-30%)", observationType: "HYPOTHETICAL_MODEL",
        badge: "Severe Domestic Crash",
        description: "Deep domestic recession and fiscal stress drive a 30% JSE equity collapse.",
        assumptions: "SA Equities: -30%; SA Property: -22%; SA Bonds: -9%; ZAR weakens -9% providing hard-currency buffer on global ETFs; Gold: +9%.",
        factors: { zarMovePct: -9.0, sarbRateBps: +100, cpiRatePct: 6.0, saEquityShockPct: -30.0, globalEquityShockPct: -3.0, techShockPct: 0, emShockPct: -8.0, goldShockPct: +9.0, pgmCommodityShockPct: -12.0 }
    },
    {
        id: "global_eq_drop_10", category: "equity", name: "Global Equity Correction (-10%)", observationType: "HYPOTHETICAL_MODEL",
        badge: "Global Pullback",
        description: "10% pullback across US, European, and developed world equity markets.",
        assumptions: "Global Equities: -10% (USD); SA Equities: -7%; ZAR weakens -3% partially cushioning ZAR-denominated offshore trackers; Gold: +4%.",
        factors: { zarMovePct: -3.0, sarbRateBps: 0, cpiRatePct: BASELINE_SA_CPI_PCT, saEquityShockPct: -7.0, globalEquityShockPct: -10.0, techShockPct: -3.0, emShockPct: -4.0, goldShockPct: +4.0, pgmCommodityShockPct: -4.0 }
    },
    {
        id: "global_eq_drop_20", category: "equity", name: "Global Equity Bear Market (-20%)", observationType: "HYPOTHETICAL_MODEL",
        badge: "Global Bear Market",
        description: "Synchronized 20% global equity bear market across developed and emerging bourses.",
        assumptions: "Global Equities: -20% (USD); SA Equities: -15%; ZAR softens -6% acting as partial shock absorber; Gold: +9%; Sovereign bonds: +2%.",
        factors: { zarMovePct: -6.0, sarbRateBps: -50, cpiRatePct: 4.2, saEquityShockPct: -15.0, globalEquityShockPct: -20.0, techShockPct: -5.0, emShockPct: -8.0, goldShockPct: +9.0, pgmCommodityShockPct: -10.0 }
    },
    {
        id: "global_eq_drop_30", category: "equity", name: "Global Equity Crash (-30%)", observationType: "HYPOTHETICAL_MODEL",
        badge: "Systemic Global Crash",
        description: "Severe 30% worldwide equity crash accompanied by global flight-to-safety.",
        assumptions: "Global Equities: -30% (USD); SA Equities: -24%; ZAR depreciates -10% partially offsetting USD declines; Gold: +14%; Global/SA sovereign bonds: +4%.",
        factors: { zarMovePct: -10.0, sarbRateBps: -100, cpiRatePct: 4.0, saEquityShockPct: -24.0, globalEquityShockPct: -30.0, techShockPct: -8.0, emShockPct: -12.0, goldShockPct: +14.0, pgmCommodityShockPct: -18.0 }
    },
    {
        id: "tech_sector_correction", category: "equity", name: "Technology Sector Correction (-30%)", observationType: "HYPOTHETICAL_MODEL",
        badge: "Tech De-Rating",
        description: "Sharp 30% valuation compression in mega-cap technology, AI, and Nasdaq growth stocks.",
        assumptions: "Tech/Nasdaq/4IR ETFs (STXNDQ, SYG4IR): -30%; S&P 500 (-15%) and MSCI World (-11%) hit via ~30–35% tech weights; SA Top 40 (-8% via Naspers/Prosus); SA Bonds & Gold stable.",
        factors: { zarMovePct: -2.0, sarbRateBps: 0, cpiRatePct: BASELINE_SA_CPI_PCT, saEquityShockPct: -4.0, globalEquityShockPct: -6.0, techShockPct: -30.0, emShockPct: -4.0, goldShockPct: +3.0, pgmCommodityShockPct: -2.0 }
    },
    {
        id: "em_selloff", category: "equity", name: "Emerging Market Sell-Off (-22%)", observationType: "HYPOTHETICAL_MODEL",
        badge: "EM Capital Flight",
        description: "Global USD liquidity squeeze triggers rapid capital outflows from Emerging Markets including South Africa.",
        assumptions: "EM Equity ETFs (STXEMG, SYGEMF): -22%; SA Equities: -16%; SA Bonds: -7%; ZAR depreciates -10% lifting developed-market offshore ETFs in ZAR; Gold: +5%.",
        factors: { zarMovePct: -10.0, sarbRateBps: +75, cpiRatePct: 5.5, saEquityShockPct: -16.0, globalEquityShockPct: -4.0, techShockPct: 0, emShockPct: -22.0, goldShockPct: +5.0, pgmCommodityShockPct: -10.0 }
    },

    // 5. COMMODITY SCENARIOS (Gold +15%/-15%, Platinum & PGM commodities)
    {
        id: "gold_up_15", category: "commodities", name: "Gold Surges +15%", observationType: "HYPOTHETICAL_MODEL",
        badge: "Safe-Haven Rally",
        description: "Geopolitical risk and central-bank demand drive USD gold bullion up +15%.",
        assumptions: "Physical Gold ETFs (GLD, ETFGLD): +15%; SA Resource miners (+6% via gold producers); Global equities soften -2%.",
        factors: { zarMovePct: -2.0, sarbRateBps: 0, cpiRatePct: BASELINE_SA_CPI_PCT, saEquityShockPct: +1.5, globalEquityShockPct: -2.0, techShockPct: 0, emShockPct: 0, goldShockPct: +15.0, pgmCommodityShockPct: +4.0 }
    },
    {
        id: "gold_down_15", category: "commodities", name: "Gold Declines -15%", observationType: "HYPOTHETICAL_MODEL",
        badge: "Safe-Haven Unwind",
        description: "Rising real yields and risk-on sentiment drive USD gold bullion down -15%.",
        assumptions: "Physical Gold ETFs (GLD, ETFGLD): -15%; SA Resource miners (-5%); Risk-on equities gain +3%.",
        factors: { zarMovePct: +2.0, sarbRateBps: +25, cpiRatePct: 4.2, saEquityShockPct: +1.0, globalEquityShockPct: +3.0, techShockPct: +2.0, emShockPct: 0, goldShockPct: -15.0, pgmCommodityShockPct: -3.0 }
    },
    {
        id: "pgm_commodities_up_20", category: "commodities", name: "Platinum & PGM Commodity Boom (+20%)", observationType: "HYPOTHETICAL_MODEL",
        badge: "Resource Upswing",
        description: "Industrial restocking and PGM supply tightness drive platinum, palladium, rhodium and base metals +20% higher.",
        assumptions: "PGM Commodity ETFs (NGPLT, ETFPLT, NGPLD, ETFRHO): +20%; SA Resources (STXRES): +16%; SA Top 40 benefits (+5%); ZAR strengthens +5% on improved SA terms of trade.",
        factors: { zarMovePct: +5.0, sarbRateBps: 0, cpiRatePct: 4.8, saEquityShockPct: +4.0, globalEquityShockPct: +2.0, techShockPct: 0, emShockPct: +4.0, goldShockPct: +4.0, pgmCommodityShockPct: +20.0 }
    },
    {
        id: "pgm_commodities_down_25", category: "commodities", name: "Platinum & Commodity Slump (-25%)", observationType: "HYPOTHETICAL_MODEL",
        badge: "Commodity Bust",
        description: "Global industrial slowdown drives platinum, palladium, rhodium and mining prices down -25%.",
        assumptions: "PGM ETFs (NGPLT, ETFPLT, NGPLD, ETFRHO): -25%; SA Resources (STXRES): -20%; SA Top 40 (-7%); ZAR weakens -6% on weaker SA export earnings.",
        factors: { zarMovePct: -6.0, sarbRateBps: 0, cpiRatePct: 4.5, saEquityShockPct: -6.0, globalEquityShockPct: -2.0, techShockPct: 0, emShockPct: -6.0, goldShockPct: -4.0, pgmCommodityShockPct: -25.0 }
    },

    // 6. HISTORICAL STRESS SCENARIOS (Configurable replay scale 50%–150%)
    {
        id: "hist_gfc_2008", category: "historical", name: "2008 Global Financial Crisis", observationType: "HISTORICAL_OBSERVATION",
        badge: "Historical Crisis (2008–09)",
        period: "May 2008 – Mar 2009 (10 months)",
        description: "Subprime banking collapse and global credit freeze triggered severe worldwide equity drawdowns while ZAR weakened sharply and SA bonds held firm.",
        assumptions: "Empirical crisis drawdowns: Global Equities -44% USD (partially cushioned in ZAR by ~25% ZAR weakness), SA Equities -38%, SA Property -28%, PGMs -42%, Gold +18% ZAR, SA Bonds +8%.",
        historicalNotes: "SA sovereign bonds and physical gold acted as primary portfolio anchors; equities required ~24 months to recover.",
        factors: { zarMovePct: -22.0, sarbRateBps: -150, cpiRatePct: 8.5, saEquityShockPct: -38.0, globalEquityShockPct: -44.0, techShockPct: -12.0, emShockPct: -20.0, goldShockPct: +8.0, pgmCommodityShockPct: -40.0 }
    },
    {
        id: "hist_covid_2020", category: "historical", name: "2020 COVID-19 Market Shock", observationType: "HISTORICAL_OBSERVATION",
        badge: "Historical Crisis (Feb–Mar 2020)",
        period: "Feb 2020 – Mar 2020 (5 weeks)",
        description: "Global pandemic lockdowns sparked the fastest equity crash in modern history alongside a ~20% Rand sell-off and sharp SA bond liquidity stress.",
        assumptions: "Empirical 5-week peak-to-trough moves: SA Equities -32%, Global Equities -31% USD (cushioned by -20% ZAR depreciation), SA Property -42%, SA Bonds -14% (initial panic), Gold +16% ZAR.",
        historicalNotes: "Sharp ZAR depreciation heavily cushioned global equity & gold ETFs for South African investors during the March 2020 trough.",
        factors: { zarMovePct: -20.0, sarbRateBps: +75, cpiRatePct: 3.3, saEquityShockPct: -32.0, globalEquityShockPct: -31.0, techShockPct: -8.0, emShockPct: -15.0, goldShockPct: +6.0, pgmCommodityShockPct: -22.0 }
    },
    {
        id: "hist_inflation_2022", category: "historical", name: "2022 Global Inflation & Rate Shock", observationType: "HISTORICAL_OBSERVATION",
        badge: "Historical Crisis (2022)",
        period: "Jan 2022 – Oct 2022 (10 months)",
        description: "Post-pandemic inflation surge drove simultaneous equity, tech, and global bond sell-offs as the Fed and SARB aggressively hiked rates.",
        assumptions: "Empirical 2022 moves: Global Equities -22% USD, Tech/Nasdaq -32%, Global/SA Bonds -10% to -15% on rate hikes (+250 bps), ZAR -12% depreciation, CPI ~7.5%, Gold resilient.",
        historicalNotes: "Traditional 60/40 global portfolios saw both stocks and bonds fall together; ZAR weakness and resources buffered SA investors.",
        factors: { zarMovePct: -12.0, sarbRateBps: +250, cpiRatePct: 7.5, saEquityShockPct: -10.0, globalEquityShockPct: -20.0, techShockPct: -24.0, emShockPct: -14.0, goldShockPct: +2.0, pgmCommodityShockPct: -8.0 }
    },
    {
        id: "hist_zar_depreciation", category: "historical", name: "Significant ZAR Depreciation Episodes (2015 / 2023)", observationType: "HISTORICAL_OBSERVATION",
        badge: "Historical FX Crises",
        period: "Dec 2015 Nenegate & May 2023 Lady R Episodes",
        description: "Sudden South African sovereign risk spikes triggered rapid ~15–18% Rand sell-offs, bond yield surges (+160 bps), and domestic bank/property drawdowns.",
        assumptions: "Empirical SA FX shocks: ZAR depreciates -16%, SA Bonds -11%, SA Property -17%, Domestic SA Equities -12% (cushioned by Rand-hedges), Offshore ETFs & Gold gain +16% in ZAR.",
        historicalNotes: "Illustrates why hard-currency offshore ETFs and gold historically provided powerful asymmetric protection during idiosyncratic SA sovereign events.",
        factors: { zarMovePct: -16.0, sarbRateBps: +160, cpiRatePct: 6.4, saEquityShockPct: -12.0, globalEquityShockPct: 0, techShockPct: 0, emShockPct: -6.0, goldShockPct: +3.0, pgmCommodityShockPct: -4.0 }
    }
];

// ─── ETF FACTOR EXPOSURE CLASSIFIER ──────────────────────────────────────────

function getCatalogEtfs(providedEtfs) {
    if (Array.isArray(providedEtfs) && providedEtfs.length > 0) return providedEtfs;
    if (typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0) return window.etfs;
    if (state && Array.isArray(state.etfs) && state.etfs.length > 0) return state.etfs;
    return getAllCanonicalEtfs() || [];
}

function resolveEtf(ticker, allEtfs) {
    const up = String(ticker || "").toUpperCase();
    const live = (allEtfs || []).find(e => String(e.ticker || "").toUpperCase() === up);
    const canon = getCanonicalEtf(up);
    return {
        ...(canon || {}),
        ...(live || {}),
        ticker: up,
        name: live?.name || canon?.fundName || up,
        assetClass: live?.assetClass || canon?.assetClass || "SA Equity"
    };
}

/**
 * Maps any JSE ETF to deterministic economic factor sensitivities (betas)
 * so Rand FX, Interest Rates, Inflation, Equity Markets, Tech, EM, Gold & PGM shocks
 * transmit accurately with full factor attribution.
 */
export function getEtfFactorSensitivities(etf) {
    const ticker = String(etf.ticker || "").toUpperCase();
    const name = `${etf.name || ""} ${etf.fundName || ""}`.toLowerCase();
    const ac = String(etf.assetClass || "").toLowerCase();

    // Platinum / Palladium / Rhodium / PGM Commodities (check BEFORE gold since "NewGold Platinum" contains "gold"!)
    if (ticker === "NGPLT" || ticker === "ETFPLT" || ticker === "NGPLD" || ticker === "ETFPLD" || ticker === "ETFRHO" || name.includes("platinum") || name.includes("palladium") || name.includes("rhodium")) {
        return {
            assetClassLabel: "Commodities (PGM/Industrial)",
            fxBeta: 1.0, rateDuration: 0.0, inflationBeta: 0.25, saEquityBeta: 0.0,
            globalEquityBeta: 0.0, techBeta: 0.0, emBeta: 0.15, goldBeta: 0.1, pgmBeta: 1.0
        };
    }
    // Physical Gold
    if (ticker === "GLD" || ticker === "ETFGLD" || (name.includes("gold") && !name.includes("miner")) || ac.includes("commod")) {
        return {
            assetClassLabel: "Commodities (Gold)",
            fxBeta: 1.0, rateDuration: 0.0, inflationBeta: 0.35, saEquityBeta: 0.0,
            globalEquityBeta: 0.0, techBeta: 0.0, emBeta: 0.0, goldBeta: 1.0, pgmBeta: 0.0
        };
    }
    // Money Market / Cash (TRACI)
    if (ticker === "STXTRA" || ticker === "NFTRCI" || name.includes("traci") || name.includes("money market") || name.includes("cash")) {
        return {
            assetClassLabel: "Cash / Money Market",
            fxBeta: 0.0, rateDuration: -0.75, inflationBeta: 0.15, saEquityBeta: 0.0,
            globalEquityBeta: 0.0, techBeta: 0.0, emBeta: 0.0, goldBeta: 0.0, pgmBeta: 0.0
        };
    }
    // SA Inflation-Linked Bonds (ILBs)
    if (ticker === "STXILB" || ticker === "FNBINF" || ticker === "NFILBI" || name.includes("inflation") || name.includes("ilbi")) {
        return {
            assetClassLabel: "Fixed Income (ILB)",
            fxBeta: 0.0, rateDuration: 2.8, inflationBeta: 0.95, saEquityBeta: 0.0,
            globalEquityBeta: 0.0, techBeta: 0.0, emBeta: 0.0, goldBeta: 0.0, pgmBeta: 0.0
        };
    }
    // Global Bonds
    if ((ac.includes("fixed") || ac.includes("bond") || name.includes("bond") || name.includes("treasury")) && (ac.includes("global") || name.includes("global") || name.includes("world") || ticker === "ETFGGB")) {
        return {
            assetClassLabel: "Global Fixed Income",
            fxBeta: 1.0, rateDuration: 3.5, inflationBeta: -0.35, saEquityBeta: 0.0,
            globalEquityBeta: 0.0, techBeta: 0.0, emBeta: 0.0, goldBeta: 0.0, pgmBeta: 0.0
        };
    }
    // SA Nominal Sovereign Bonds (GOVI)
    if (ac.includes("fixed") || ac.includes("bond") || name.includes("govi") || name.includes("bond") || name.includes("income")) {
        return {
            assetClassLabel: "SA Fixed Income",
            fxBeta: 0.0, rateDuration: 5.5, inflationBeta: -0.65, saEquityBeta: 0.08,
            globalEquityBeta: 0.0, techBeta: 0.0, emBeta: 0.12, goldBeta: 0.0, pgmBeta: 0.0
        };
    }
    // Global Property
    if ((ac.includes("property") || ac.includes("real estate") || name.includes("property") || name.includes("reit")) && (ac.includes("global") || name.includes("global") || ticker === "SYGP" || ticker === "GLPROP")) {
        return {
            assetClassLabel: "Global Property",
            fxBeta: 1.0, rateDuration: 4.5, inflationBeta: -0.2, saEquityBeta: 0.0,
            globalEquityBeta: 0.65, techBeta: 0.0, emBeta: 0.0, goldBeta: 0.0, pgmBeta: 0.0
        };
    }
    // SA Property / REITs
    if (ac.includes("property") || ac.includes("real estate") || name.includes("property") || name.includes("reit") || ticker === "STXPRO" || ticker === "CSPROP") {
        return {
            assetClassLabel: "SA Property (REITs)",
            fxBeta: 0.15, rateDuration: 6.5, inflationBeta: -0.45, saEquityBeta: 0.72,
            globalEquityBeta: 0.05, techBeta: 0.0, emBeta: 0.25, goldBeta: 0.0, pgmBeta: 0.0
        };
    }
    // US Tech / Nasdaq / 4IR
    if (ticker === "STXNDQ" || ticker === "SYG4IR" || name.includes("nasdaq") || name.includes("4th industrial") || name.includes("tech") || name.includes("ai ")) {
        return {
            assetClassLabel: "Global Equity (Tech)",
            fxBeta: 1.0, rateDuration: 2.2, inflationBeta: -0.3, saEquityBeta: 0.0,
            globalEquityBeta: 0.95, techBeta: 1.0, emBeta: 0.0, goldBeta: 0.0, pgmBeta: 0.0
        };
    }
    // Emerging Markets Equity
    if (ticker === "STXEMG" || ticker === "SYGEMF" || ticker === "FNBEMG" || name.includes("emerging") || name.includes("china")) {
        return {
            assetClassLabel: "Emerging Markets Equity",
            fxBeta: 0.90, rateDuration: 1.5, inflationBeta: -0.1, saEquityBeta: 0.15,
            globalEquityBeta: 0.55, techBeta: 0.25, emBeta: 1.0, goldBeta: 0.0, pgmBeta: 0.10
        };
    }
    // US S&P 500
    if (ticker === "SYG500" || ticker === "STX500" || ticker === "CSP500" || ticker === "ETF500" || name.includes("s&p 500") || name.includes("s&p500")) {
        return {
            assetClassLabel: "Global Equity (US)",
            fxBeta: 1.0, rateDuration: 1.5, inflationBeta: -0.15, saEquityBeta: 0.0,
            globalEquityBeta: 1.0, techBeta: 0.34, emBeta: 0.0, goldBeta: 0.0, pgmBeta: 0.0
        };
    }
    // Broad Global Developed Equity (MSCI World / All-World)
    if (ac.includes("global") || name.includes("world") || name.includes("global") || name.includes("euro") || name.includes("ftse") || etf.isOffshore) {
        return {
            assetClassLabel: "Global Equity",
            fxBeta: 1.0, rateDuration: 1.4, inflationBeta: -0.15, saEquityBeta: 0.0,
            globalEquityBeta: 0.95, techBeta: 0.25, emBeta: 0.05, goldBeta: 0.0, pgmBeta: 0.0
        };
    }
    // SA Resources Equity
    if (ticker === "STXRES" || name.includes("resource")) {
        return {
            assetClassLabel: "SA Equity (Resources)",
            fxBeta: 0.55, rateDuration: 0.6, inflationBeta: 0.35, saEquityBeta: 0.85,
            globalEquityBeta: 0.15, techBeta: 0.0, emBeta: 0.35, goldBeta: 0.30, pgmBeta: 0.72
        };
    }
    // SA Financials / Dividend Domestic Equity
    if (ticker === "STXFIN" || ticker === "STXDIV" || name.includes("fin") || name.includes("divi")) {
        return {
            assetClassLabel: "SA Equity (Domestic)",
            fxBeta: 0.12, rateDuration: 2.2, inflationBeta: -0.25, saEquityBeta: 1.0,
            globalEquityBeta: 0.05, techBeta: 0.0, emBeta: 0.30, goldBeta: 0.0, pgmBeta: 0.0
        };
    }
    // Broad SA Equity (Top 40 / Capped All Share / SWIX — ~52% Rand-hedge * 0.65 = ~0.34 FX beta)
    return {
        assetClassLabel: "SA Equity",
        fxBeta: 0.34, rateDuration: 1.6, inflationBeta: -0.10, saEquityBeta: 1.0,
        globalEquityBeta: 0.10, techBeta: 0.12, emBeta: 0.30, goldBeta: 0.08, pgmBeta: 0.18
    };
}

function round(v, d = 2) {
    if (!Number.isFinite(v)) return 0;
    const f = Math.pow(10, d);
    return Math.round(v * f) / f;
}

function normalizeAllocations(rawAllocations) {
    const clean = {};
    let total = 0;
    Object.entries(rawAllocations || {}).forEach(([t, w]) => {
        const val = Number(w);
        if (Number.isFinite(val) && val > 0) {
            const up = String(t).toUpperCase().trim();
            clean[up] = (clean[up] || 0) + val;
            total += val;
        }
    });
    if (total <= 0) return {};
    const out = {};
    Object.entries(clean).forEach(([t, w]) => { out[t] = round((w / total) * 100, 2); });
    return out;
}

// ─── CORE STRESS SCENARIO EVALUATOR ──────────────────────────────────────────

/**
 * Evaluates a predefined or custom combined economic shock scenario against a portfolio.
 * @param {string|Object} scenarioOrId - Scenario ID from STRESS_LAB_SCENARIOS or custom scenario object
 * @param {Object} rawAllocations - { TICKER: weightPct }
 * @param {Object} options - { capitalZar, severityScale, allEtfs, portfolioName }
 */
export function evaluateStressScenario(scenarioOrId, rawAllocations, options = {}) {
    const allEtfs = getCatalogEtfs(options.allEtfs);
    const capitalZar = Number(options.capitalZar) > 0 ? Number(options.capitalZar) : 500000;
    const severityScale = Number(options.severityScale) > 0 ? Math.max(0.25, Math.min(2.0, Number(options.severityScale))) : 1.0;

    const scenario = typeof scenarioOrId === "string"
        ? (STRESS_LAB_SCENARIOS.find(s => s.id === scenarioOrId) || STRESS_LAB_SCENARIOS[0])
        : scenarioOrId;

    const allocations = normalizeAllocations(rawAllocations);
    const tickers = Object.keys(allocations);

    if (tickers.length === 0) {
        return { isEmpty: true, scenarioId: scenario?.id || "empty", error: "No active ETF allocations provided." };
    }

    const fRaw = scenario.factors || {};
    const scale = scenario.category === "historical" ? severityScale : 1.0;
    const f = {
        zarMovePct: (Number(fRaw.zarMovePct) || 0) * scale,
        sarbRateBps: (Number(fRaw.sarbRateBps) || 0) * scale,
        cpiRatePct: Number.isFinite(Number(fRaw.cpiRatePct)) ? Number(fRaw.cpiRatePct) : BASELINE_SA_CPI_PCT,
        saEquityShockPct: (Number(fRaw.saEquityShockPct) || 0) * scale,
        globalEquityShockPct: (Number(fRaw.globalEquityShockPct) || 0) * scale,
        techShockPct: (Number(fRaw.techShockPct) || 0) * scale,
        emShockPct: (Number(fRaw.emShockPct) || 0) * scale,
        goldShockPct: (Number(fRaw.goldShockPct) || 0) * scale,
        pgmCommodityShockPct: (Number(fRaw.pgmCommodityShockPct) || 0) * scale
    };

    // FX translation move: if ZAR appreciates (+10%), USD asset in ZAR changes by 1/(1+0.10)-1 = -9.09%;
    // if ZAR depreciates (-10%), USD asset in ZAR changes by +10.0%
    const fxTranslationPct = f.zarMovePct >= 0
        ? ((1 / (1 + f.zarMovePct / 100)) - 1) * 100
        : Math.abs(f.zarMovePct);

    const cpiDeltaPct = f.cpiRatePct - BASELINE_SA_CPI_PCT;
    const rateDeltaPct = f.sarbRateBps / 100; // e.g., +200 bps = +2.0%

    const etfContributions = [];
    const assetClassMap = {};
    const factorTotalsPct = {
        currencyFx: 0,
        saEquity: 0,
        globalEquityTech: 0,
        interestRates: 0,
        inflationEffect: 0,
        commodities: 0
    };

    let portfolioGainLossPct = 0;

    tickers.forEach(ticker => {
        const weightPct = allocations[ticker];
        const w = weightPct / 100;
        const etf = resolveEtf(ticker, allEtfs);
        const sens = getEtfFactorSensitivities(etf);

        // Compute additive factor shocks per ETF
        const fxComponent = sens.fxBeta * fxTranslationPct;
        const rateComponent = -sens.rateDuration * rateDeltaPct; // +1% rate hike => -duration% price move (cash negative duration => positive carry)
        const inflationComponent = sens.inflationBeta * cpiDeltaPct * 1.1;
        const saEqComponent = sens.saEquityBeta * f.saEquityShockPct;
        const globalEqTechComponent =
            (sens.globalEquityBeta * f.globalEquityShockPct) +
            (sens.techBeta * f.techShockPct) +
            (sens.emBeta * f.emShockPct);
        const commodityComponent =
            (sens.goldBeta * f.goldShockPct) +
            (sens.pgmBeta * f.pgmCommodityShockPct);

        // Bound single ETF shock to realistic [-85%, +120%] floor/ceiling
        const rawEtfShockPct = fxComponent + rateComponent + inflationComponent + saEqComponent + globalEqTechComponent + commodityComponent;
        const etfShockPct = round(Math.max(-85, Math.min(120, rawEtfShockPct)), 2);

        const valueBeforeZar = Math.round(capitalZar * w);
        const impactZar = Math.round(valueBeforeZar * (etfShockPct / 100));
        const valueAfterZar = valueBeforeZar + impactZar;
        const portfolioContribPct = round(w * etfShockPct, 2);

        portfolioGainLossPct += w * etfShockPct;

        // Track multi-factor risk attribution weighted by portfolio share
        factorTotalsPct.currencyFx += w * fxComponent;
        factorTotalsPct.saEquity += w * saEqComponent;
        factorTotalsPct.globalEquityTech += w * globalEqTechComponent;
        factorTotalsPct.interestRates += w * rateComponent;
        factorTotalsPct.inflationEffect += w * inflationComponent;
        factorTotalsPct.commodities += w * commodityComponent;

        // Identify primary driver for explainability
        const driverPairs = [
            ["Rand / FX Translation", Math.abs(fxComponent)],
            ["Interest Rates / Duration", Math.abs(rateComponent)],
            ["Inflation / CPI", Math.abs(inflationComponent)],
            ["SA Equity Market", Math.abs(saEqComponent)],
            ["Global Equity / Tech / EM", Math.abs(globalEqTechComponent)],
            ["Gold & Commodities", Math.abs(commodityComponent)]
        ].sort((a, b) => b[1] - a[1]);

        etfContributions.push({
            ticker,
            name: etf.name,
            assetClass: sens.assetClassLabel,
            weightPct,
            valueBeforeZar,
            etfShockPct,
            portfolioContribPct,
            impactZar,
            valueAfterZar,
            fxBeta: sens.fxBeta,
            primaryDriver: driverPairs[0][1] > 0.05 ? driverPairs[0][0] : "Low Direct Sensitivity"
        });

        // Asset class aggregation
        if (!assetClassMap[sens.assetClassLabel]) {
            assetClassMap[sens.assetClassLabel] = {
                assetClass: sens.assetClassLabel,
                weightPct: 0,
                valueBeforeZar: 0,
                impactZar: 0,
                portfolioContribPct: 0
            };
        }
        assetClassMap[sens.assetClassLabel].weightPct = round(assetClassMap[sens.assetClassLabel].weightPct + weightPct, 1);
        assetClassMap[sens.assetClassLabel].valueBeforeZar += valueBeforeZar;
        assetClassMap[sens.assetClassLabel].impactZar += impactZar;
        assetClassMap[sens.assetClassLabel].portfolioContribPct = round(assetClassMap[sens.assetClassLabel].portfolioContribPct + portfolioContribPct, 2);
    });

    portfolioGainLossPct = round(portfolioGainLossPct, 2);
    const randProfitLoss = Math.round(capitalZar * (portfolioGainLossPct / 100));
    const portfolioValueAfterZar = Math.round(capitalZar + randProfitLoss);

    // Real return adjusted for scenario CPI: (1 + nominal) / (1 + cpi) - 1
    const baselineRealReturnPct = round(((1 / (1 + BASELINE_SA_CPI_PCT / 100)) - 1) * 100, 2);
    const realReturnPct = round((((1 + portfolioGainLossPct / 100) / (1 + f.cpiRatePct / 100)) - 1) * 100, 2);
    const realValueAfterZar = Math.round(capitalZar * (1 + realReturnPct / 100));

    // Asset class contribution list sorted by absolute impact
    const totalAbsAssetImpact = Object.values(assetClassMap).reduce((s, a) => s + Math.abs(a.impactZar), 0) || 1;
    const assetClassContributions = Object.values(assetClassMap)
        .map(a => ({
            ...a,
            shareOfAbsImpactPct: round((Math.abs(a.impactZar) / totalAbsAssetImpact) * 100, 1)
        }))
        .sort((a, b) => Math.abs(b.impactZar) - Math.abs(a.impactZar));

    // Risk factor attribution table
    const factorDefs = [
        { key: "currencyFx", label: "Currency / FX Translation", pct: round(factorTotalsPct.currencyFx, 2) },
        { key: "saEquity", label: "SA Equity Market Beta", pct: round(factorTotalsPct.saEquity, 2) },
        { key: "globalEquityTech", label: "Global Equity / Tech / EM", pct: round(factorTotalsPct.globalEquityTech, 2) },
        { key: "interestRates", label: "SARB Interest Rates & Duration", pct: round(factorTotalsPct.interestRates, 2) },
        { key: "inflationEffect", label: "Inflation / CPI Sensitivity", pct: round(factorTotalsPct.inflationEffect, 2) },
        { key: "commodities", label: "Gold & PGM Commodities", pct: round(factorTotalsPct.commodities, 2) }
    ];
    const sumAbsFactor = factorDefs.reduce((s, d) => s + Math.abs(d.pct), 0) || 1;
    const riskAttribution = factorDefs
        .map(d => ({
            factor: d.label,
            key: d.key,
            contributionPct: d.pct,
            contributionZar: Math.round(capitalZar * (d.pct / 100)),
            shareOfRiskPct: round((Math.abs(d.pct) / sumAbsFactor) * 100, 1)
        }))
        .filter(d => Math.abs(d.contributionPct) >= 0.01)
        .sort((a, b) => Math.abs(b.contributionPct) - Math.abs(a.contributionPct));

    etfContributions.sort((a, b) => a.impactZar - b.impactZar); // worst hit first

    const isHistorical = scenario.observationType === "HISTORICAL_OBSERVATION";
    const isCustom = scenario.observationType === "CUSTOM_COMBINED_SIMULATION";

    return {
        isEmpty: false,
        scenarioId: scenario.id,
        scenarioName: scenario.category === "historical" && severityScale !== 1
            ? `${scenario.name} (${Math.round(severityScale * 100)}% Severity)`
            : scenario.name,
        category: scenario.category,
        badge: scenario.badge || "Stress Scenario",
        period: scenario.period || null,
        description: scenario.description || "",
        severityScale: scale,
        portfolioName: options.portfolioName || "Selected Portfolio",
        allocations,
        factorsApplied: f,
        baseline: {
            portfolioValueZar: Math.round(capitalZar),
            nominalReturnPct: 0,
            cpiRatePct: BASELINE_SA_CPI_PCT,
            realReturnPct: baselineRealReturnPct
        },
        afterScenario: {
            portfolioValueZar: portfolioValueAfterZar,
            randProfitLoss,
            percentGainLoss: portfolioGainLossPct,
            cpiRatePct: f.cpiRatePct,
            realReturnPct,
            realValueAfterZar,
            deltaVsBaselineZar: randProfitLoss,
            deltaVsBaselinePct: portfolioGainLossPct
        },
        etfContributions,
        assetClassContributions,
        riskAttribution,
        provenance: {
            observationType: scenario.observationType || "HYPOTHETICAL_MODEL",
            label: isHistorical ? "Historical Observation" : (isCustom ? "Custom Combined Model Estimate" : "Hypothetical Model Estimate"),
            assumptions: scenario.assumptions || "Multi-factor ETF beta transmission model using documented JSE asset class, duration, and FX sensitivities.",
            historicalNotes: scenario.historicalNotes || null,
            disclaimer: isHistorical
                ? "Historical Observation: Derived from empirical crisis-period market drawdowns scaled by portfolio weights. Past crisis correlations and magnitudes do not guarantee future behaviour."
                : "Hypothetical Model Estimate: Calculated deterministically from multi-factor ETF sensitivities (FX beta, bond duration, equity beta, commodity beta). Not a forecast or regulated FAIS financial advice."
        }
    };
}

/**
 * Builds and evaluates a custom combined multi-shock economic scenario.
 */
export function runCustomCombinedScenario(customShocks = {}, rawAllocations, options = {}) {
    const shocks = {
        zarMovePct: Number(customShocks.zarMovePct) || 0,
        sarbRateBps: Number(customShocks.sarbRateBps) || 0,
        cpiRatePct: Number.isFinite(Number(customShocks.cpiRatePct)) ? Number(customShocks.cpiRatePct) : BASELINE_SA_CPI_PCT,
        saEquityShockPct: Number(customShocks.saEquityShockPct) || 0,
        globalEquityShockPct: Number(customShocks.globalEquityShockPct) || 0,
        techShockPct: Number(customShocks.techShockPct) || 0,
        emShockPct: Number(customShocks.emShockPct) || 0,
        goldShockPct: Number(customShocks.goldShockPct) || 0,
        pgmCommodityShockPct: Number(customShocks.pgmCommodityShockPct) || 0
    };

    const activeParts = [];
    if (shocks.zarMovePct !== 0) activeParts.push(`ZAR ${shocks.zarMovePct > 0 ? "+" : ""}${shocks.zarMovePct}%`);
    if (shocks.sarbRateBps !== 0) activeParts.push(`SARB ${shocks.sarbRateBps > 0 ? "+" : ""}${shocks.sarbRateBps} bps`);
    if (shocks.cpiRatePct !== BASELINE_SA_CPI_PCT) activeParts.push(`CPI ${shocks.cpiRatePct}%`);
    if (shocks.saEquityShockPct !== 0) activeParts.push(`SA Eq ${shocks.saEquityShockPct}%`);
    if (shocks.globalEquityShockPct !== 0) activeParts.push(`Global Eq ${shocks.globalEquityShockPct}%`);
    if (shocks.techShockPct !== 0) activeParts.push(`Tech ${shocks.techShockPct}%`);
    if (shocks.goldShockPct !== 0) activeParts.push(`Gold ${shocks.goldShockPct > 0 ? "+" : ""}${shocks.goldShockPct}%`);
    if (shocks.pgmCommodityShockPct !== 0) activeParts.push(`PGMs ${shocks.pgmCommodityShockPct > 0 ? "+" : ""}${shocks.pgmCommodityShockPct}%`);

    const customScenario = {
        id: customShocks.id || `custom_combined_${Date.now()}`,
        category: "custom",
        name: customShocks.name || (activeParts.length > 0 ? `Custom Shock: ${activeParts.slice(0, 3).join(" · ")}` : "Custom Combined Scenario (No Shocks)"),
        observationType: "CUSTOM_COMBINED_SIMULATION",
        badge: "Custom Multi-Shock",
        description: `User-configured combined economic stress test: ${activeParts.join(", ") || "unchanged baseline"}.`,
        assumptions: "Simultaneous multi-factor transmission across direct/indirect FX beta, bond duration, CPI inflation sensitivity, equity beta, and commodity exposures.",
        factors: shocks
    };

    return evaluateStressScenario(customScenario, rawAllocations, options);
}

/**
 * Evaluates multiple scenarios side-by-side against the same portfolio & unchanged baseline.
 */
export function compareStressScenarios(scenariosList = [], rawAllocations, options = {}) {
    const results = scenariosList
        .map(item => evaluateStressScenario(item, rawAllocations, options))
        .filter(r => r && !r.isEmpty);

    if (results.length === 0) return { baseline: null, scenarios: [], worstScenario: null, bestScenario: null };

    const sortedByReturn = [...results].sort((a, b) => a.afterScenario.percentGainLoss - b.afterScenario.percentGainLoss);
    return {
        baseline: results[0].baseline,
        scenarios: results.map(r => {
            const worstEtf = r.etfContributions[0];
            const bestEtf = r.etfContributions[r.etfContributions.length - 1];
            const topRiskFactor = r.riskAttribution[0];
            return {
                scenarioId: r.scenarioId,
                scenarioName: r.scenarioName,
                category: r.category,
                observationLabel: r.provenance.label,
                portfolioValueAfterZar: r.afterScenario.portfolioValueZar,
                randProfitLoss: r.afterScenario.randProfitLoss,
                percentGainLoss: r.afterScenario.percentGainLoss,
                cpiRatePct: r.afterScenario.cpiRatePct,
                realReturnPct: r.afterScenario.realReturnPct,
                worstEtf: worstEtf ? `${worstEtf.ticker} (${worstEtf.etfShockPct >= 0 ? "+" : ""}${worstEtf.etfShockPct}%)` : "N/A",
                bestEtf: bestEtf ? `${bestEtf.ticker} (${bestEtf.etfShockPct >= 0 ? "+" : ""}${bestEtf.etfShockPct}%)` : "N/A",
                primaryRiskDriver: topRiskFactor ? `${topRiskFactor.factor} (${topRiskFactor.shareOfRiskPct}%)` : "Baseline"
            };
        }),
        worstScenario: sortedByReturn[0],
        bestScenario: sortedByReturn[sortedByReturn.length - 1]
    };
}
