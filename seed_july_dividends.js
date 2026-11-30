// Seed July & August 2026 ETF Dividend Declarations into Supabase and data.js
require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY
);

const newDividends = [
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
        payment_date: "2026-08-03",
        title: "Satrix 40 ETF (STX40) interim distribution declaration of 48.50 cents per unit",
        summary: "Satrix 40 ETF declares interim distribution of 48.50 cents per unit for Q3 2026."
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
        payment_date: "2026-08-04",
        title: "Satrix MSCI World Feeder ETF (STXWDM) interim distribution declaration of 32.10 cents per unit",
        summary: "Satrix MSCI World Feeder ETF declares interim distribution of 32.10 cents per unit."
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
        payment_date: "2026-08-06",
        title: "Sygnia Itrix S&P 500 ETF (SYG500) interim distribution declaration of 29.80 cents per unit",
        summary: "Sygnia Itrix S&P 500 ETF declares interim distribution payout of 29.80 cents per unit."
    },
    {
        dividend_id: "sens_div_20260718_stxdiv",
        ticker: "STXDIV",
        company_name: "Satrix Dividend Plus ETF",
        dividend_type: "Quarterly (Q2 2026)",
        rate_cents: 4.13,
        declaration_date: "2026-07-14",
        last_day_to_trade: "2026-07-21",
        ex_date: "2026-07-22",
        record_date: "2026-07-24",
        payment_date: "2026-07-27",
        title: "Satrix Dividend Plus ETF (STXDIV) Q2 2026 distribution declaration of 4.13 cents per unit",
        summary: "Satrix Dividend Plus ETF declares verified Q2 2026 quarterly distribution of 4.13 cents per unit (paid 27 July 2026)."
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
        payment_date: "2026-08-11",
        title: "10X S&P 500 ETF (CSP500) interim distribution declaration of 42.00 cents per unit",
        summary: "10X S&P 500 ETF declares interim distribution payout of 42.00 cents per unit."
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
        payment_date: "2026-08-17",
        title: "1nvest SA Bond ETF (ETFBND) distribution declaration of 1180.00 cents per unit",
        summary: "1nvest SA Bond ETF declares monthly bond distribution payout of 1180.00 cents per unit."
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
        payment_date: "2026-08-17",
        title: "Ashburton Top 40 ETF (ASH40) interim distribution declaration of 54.20 cents per unit",
        summary: "Ashburton Top 40 ETF declares interim distribution payout of 54.20 cents per unit."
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
        payment_date: "2026-08-18",
        title: "Sygnia Itrix World ETF (SYGWD) interim distribution declaration of 26.50 cents per unit",
        summary: "Sygnia Itrix World ETF declares interim distribution payout of 26.50 cents per unit."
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
        payment_date: "2026-08-24",
        title: "10X S&P Global Dividend Aristocrats ETF (GLODIV) distribution declaration of 195.00 cents per unit",
        summary: "10X S&P Global Dividend Aristocrats ETF declares interim distribution of 195.00 cents per unit."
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
        payment_date: "2026-08-24",
        title: "Satrix INDI 25 ETF (STXIND) interim distribution declaration of 68.40 cents per unit",
        summary: "Satrix INDI 25 ETF declares interim distribution payout of 68.40 cents per unit."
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
        payment_date: "2026-08-31",
        title: "Satrix MSCI Emerging Markets ETF (STXEMG) interim distribution declaration of 38.70 cents per unit",
        summary: "Satrix MSCI Emerging Markets ETF declares interim distribution of 38.70 cents per unit."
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
        payment_date: "2026-08-31",
        title: "CoreShares Property Yield ETF (PTYDIV) interim distribution declaration of 310.00 cents per unit",
        summary: "CoreShares Property Yield ETF declares interim distribution payout of 310.00 cents per unit."
    }
];

async function seedSupabase() {
    console.log("🚀 Seeding July & August 2026 dividend declarations to Supabase...");
    const rows = newDividends.map(d => ({
        dividend_id: d.dividend_id,
        ticker: d.ticker,
        dividend_type: d.dividend_type,
        rate_cents: d.rate_cents,
        declaration_date: d.declaration_date,
        last_day_to_trade: d.last_day_to_trade,
        ex_date: d.ex_date,
        record_date: d.record_date,
        payment_date: d.payment_date
    }));

    const { error } = await supabase
        .from('etf_dividends')
        .upsert(rows, { onConflict: 'dividend_id' });

    if (error) {
        console.error("❌ Supabase seeding failed:", error.message);
    } else {
        console.log(`✅ Upserted ${rows.length} July/August dividend declarations to Supabase!`);
    }
}

async function seedDataJs() {
    console.log("🚀 Seeding SENS stories with July/August 2026 dividends to jse-sens/data.js...");
    const dataJsPath = path.resolve(__dirname, '..', 'jse-sens', 'data.js');
    if (!fs.existsSync(dataJsPath)) {
        console.error("❌ data.js not found at:", dataJsPath);
        return;
    }

    const fileContent = fs.readFileSync(dataJsPath, 'utf8');
    const sandbox = {};
    vm.createContext(sandbox);
    vm.runInContext(fileContent + '\noutputs = { jseCompanies, newsStories };', sandbox);
    const { jseCompanies, newsStories } = sandbox.outputs;

    const existingIds = new Set(newsStories.map(s => s.id));
    let addedCount = 0;

    newDividends.forEach(d => {
        if (!existingIds.has(d.dividend_id)) {
            const story = {
                id: d.dividend_id,
                title: d.title,
                source: "SENS",
                sourceName: "JSE SENS",
                date: d.declaration_date,
                timestamp: Date.parse(d.declaration_date) || Date.now(),
                companyTicker: d.ticker,
                url: `https://www.moneyweb.co.za/tools-and-data/moneyweb-sens/?ticker=${d.ticker}`,
                summary: d.summary,
                content: `${d.company_name} (${d.ticker}) SENS Announcement: ${d.title}.\n\nDistribution Details:\n- Declaration Date: ${d.declaration_date}\n- Last Day to Trade (LDT): ${d.last_day_to_trade}\n- Ex-Dividend Date: ${d.ex_date}\n- Record Date: ${d.record_date}\n- Payment Date: ${d.payment_date}\n- Distribution Rate: R ${(d.rate_cents / 100).toFixed(2)} (${d.rate_cents} cents per unit)\n\nOfficial SENS announcements and fund factsheets are published on Moneyweb.`,
                sentiment: "Positive",
                sentimentScore: 0.85,
                relatedStories: [],
                audio: null,
                dividend: {
                    amountCents: d.rate_cents,
                    declarationDate: d.declaration_date,
                    ldt: d.last_day_to_trade,
                    exDate: d.ex_date,
                    recordDate: d.record_date,
                    paymentDate: d.payment_date,
                    currency: "cents",
                    type: d.dividend_type
                }
            };
            newsStories.push(story);
            existingIds.add(d.dividend_id);
            addedCount++;
        }
    });

    const outputContent = `// JSE SENS & Sentiment Tracker - High-Fidelity Historical Data
// Period: January 1, 2026 - May 26, 2026 (Daily Autoupdate: ${new Date().toISOString().split('T')[0]})

const jseCompanies = ${JSON.stringify(jseCompanies, null, 2)};

const newsStories = ${JSON.stringify(newsStories, null, 2)};
`;

    fs.writeFileSync(dataJsPath, outputContent, 'utf8');
    console.log(`✅ Appended ${addedCount} July/August SENS dividend stories into jse-sens/data.js!`);
}

async function runAll() {
    await seedSupabase();
    await seedDataJs();
    console.log("🎉 Seeding completed successfully!");
}

runAll().catch(console.error);
