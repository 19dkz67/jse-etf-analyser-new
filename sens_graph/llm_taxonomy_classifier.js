/**
 * sens_graph/llm_taxonomy_classifier.js
 * Institutional JSE SENS Controlled Taxonomy Classifier powered by LLMs
 * (OpenAI gpt-4.1-mini & Google Gemini gemini-3.8-flash failover).
 *
 * Classifies both current and future JSE SENS announcements into the 16 canonical
 * ControlledEventType categories, evaluates JSE §3.4 price sensitivity, sentiment,
 * confidence, rationale, and resolves issuer tickers. Shares a persistent SHA-256
 * cache (sens_graph/llm_classifications_cache.json) with Python's SENSClassificationService.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');

const ANALYZER_ROOT = path.resolve(__dirname, '..');
const CACHE_FILE_PATH = path.join(__dirname, 'llm_classifications_cache.json');
const SENS_API_URL = process.env.SENS_FEED_URL || `http://127.0.0.1:${process.env.PORT || 8080}/api/sens-data`;

const VALID_EVENT_CATEGORIES = [
    'Financial results',
    'Trading statements',
    'Dividends and distributions',
    'Dividend declarations and changes',
    'Earnings guidance',
    'Cautionary announcements',
    'Acquisitions and disposals',
    'Mergers and takeovers',
    'Rights offers and capital raisings',
    'Share buybacks',
    'Board and executive changes',
    'Operational updates',
    'Regulatory and legal developments',
    'Debt and funding announcements',
    'Listing, suspension and termination notices',
    'Other or unclassified announcements'
];

const VALID_EVENT_SET = new Set(VALID_EVENT_CATEGORIES);
const CANONICAL_LOOKUP = new Map(VALID_EVENT_CATEGORIES.map(v => [v.toLowerCase(), v]));
CANONICAL_LOOKUP.set('other', 'Other or unclassified announcements');
CANONICAL_LOOKUP.set('unclassified', 'Other or unclassified announcements');

function loadEnvFiles() {
    const candidates = [
        path.join(ANALYZER_ROOT, '.env'),
        path.resolve(ANALYZER_ROOT, '..', '.env'),
        path.join(process.env.USERPROFILE || process.env.HOME || '', '.env')
    ];
    for (const f of candidates) {
        if (!f || !fs.existsSync(f)) continue;
        try {
            const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed || trimmed.startsWith('#')) continue;
                const eq = trimmed.indexOf('=');
                if (eq === -1) continue;
                const k = trimmed.slice(0, eq).trim();
                const v = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
                if (k && v && !process.env[k]) {
                    process.env[k] = v;
                }
            }
        } catch (_) {}
    }
}

loadEnvFiles();

const LLM_SYSTEM_PROMPT = `You are a senior Johannesburg Stock Exchange (JSE) SENS regulatory compliance analyst.
Classify each JSE SENS / market disclosure into EXACTLY ONE of the 16 controlled taxonomy categories below, evaluate JSE Listings Requirements §3.4 price sensitivity, financial sentiment, confidence (0.0-1.0), and resolve the JSE ticker if the raw ticker is missing or generic ('JSE').

CONTROLLED 16-CLASS SENS TAXONOMY (category MUST match one exact string):
1. "Trading statements" — JSE §3.4(b) initial/further/updated trading statements (>=20% EPS/HEPS change) or combined trading statement & operational update. (Usually price_sensitive: true)
2. "Financial results" — Audited annual financial statements (AFS), reviewed/unreviewed condensed interim/quarterly results, short-form financial results, preliminary results, restatements, or notice of availability of AFS/Integrated Annual Report. (price_sensitive: true for actual results releases/restatements; false for routine notice of availability of IAR/AFS with no changes)
3. "Earnings guidance" — Forward HEPS/EPS/earnings range guidance or profit outlook outside a formal trading statement. (price_sensitive: true)
4. "Dividend declarations and changes" — Declaration, revision, or cancellation of cash/scrip/special dividends or ETF/REIT distributions stating a payout rate per share/unit. (price_sensitive: true)
5. "Dividends and distributions" — Dividend currency conversion/FX rates, scrip reinvestment prices, distribution of circulars, or routine distribution payment mechanics after declaration. (price_sensitive: false)
6. "Cautionary announcements" — New cautionary, renewal of cautionary, withdrawal of cautionary, or odd-lot offer. (price_sensitive: true)
7. "Mergers and takeovers" — Firm intention (TRP Reg 101), scheme of arrangement, mandatory/general takeover offer, merger, or amalgamation. (price_sensitive: true)
8. "Acquisitions and disposals" — JSE Sec 9 Category 1 or Category 2 acquisitions/disposals of businesses/assets/properties, related-party asset deals, or major shareholding notifications (Companies Act s122 / TRP121.1 / TR-1). (price_sensitive: true for corporate M&A/asset deals; false for routine institutional s122 shareholding filings)
9. "Rights offers and capital raisings" — Rights offers, claw-back offers, accelerated bookbuilds, vendor placings, private placements, or exempt equity offerings (Form D). (price_sensitive: true)
10. "Share buybacks" — General/specific share repurchases, 'Transactions in own shares' / 'Transaction in Own Shares', or treasury share buyback cancellations. (price_sensitive: true for launching/completing major buyback programmes; false for routine daily 'transactions in own shares' execution filings)
11. "Board and executive changes" — JSE §3.59 board/directorate/committee/company secretary/sponsor changes, CEO/CFO appointments/extensions/resignations, §3.63 director/associate/share-scheme/PDMR dealings in securities, B-BBEE compliance reports, and Notice or Results of AGM/EGM/General Meetings. (price_sensitive: false unless sudden unexpected CEO/CFO exit)
12. "Operational updates" — Quarterly production/sales reports, drilling/exploration results, mine suspensions/restarts, business/operational updates, or structured fund quarterly investor reports. (price_sensitive: true for mine suspensions, major operational halts, or major discoveries; false for routine quarterly reports)
13. "Regulatory and legal developments" — Competition Commission/Tribunal rulings, material litigation, SARB/regulatory approvals, licence grants/revocations, or regulatory enforcement. (price_sensitive: true if company-specific and material; false if general macro policy news)
14. "Debt and funding announcements" — DMTN note issuances/taps, bond interest payment notifications, early/final/partial redemptions of notes/debentures/ETFs ('Partial Redemption of ... Securities'), credit facilities, Tier 1/2 notes, or credit ratings. (price_sensitive: false)
15. "Listing, suspension and termination notices" — New financial instrument listings, 'Listing of Additional ... Securities', inward/secondary listings, cancellation of listing notices, trading suspensions, or full/partial delistings ('Partial de-listing of ...'). (price_sensitive: false for routine additional ETF/note/AMC unit listings; true for corporate IPOs, trading suspensions, or corporate delistings)
16. "Other or unclassified announcements" — General market/macro news articles not representing a JSE issuer SENS filing (e.g. general AI, wealth, or political news) or miscellaneous notices outside classes 1-15. (price_sensitive: false, confidence <= 0.45)

TICKER RESOLUTION RULES:
- If raw ticker is 'JSE' or empty, inspect the company/ETF name in the headline (e.g. 'NINETY ONE PLC' -> 'N91', 'SOUTH32 LIMITED' -> 'S32', 'Tsogo Sun Limited' -> 'TSG', 'Listing Of Additional Satrix 40' -> 'STX40', 'Satrix Property' -> 'STXPRO', 'Satrix Msci World' -> 'STXWDM', 'Satrix Govi' -> 'STXGVI', 'Satrix Nasdaq 100' -> 'STXNDQ', 'Satrix S&P 500' -> 'STX500', 'Satrix Resi' -> 'STXRES', 'Satrix Indi' -> 'STXIND', 'Satrix Fini' -> 'STXFIN', 'Satrix Divi' -> 'STXDIV', '1nvestGold' -> 'ETFGLD', 'NewGold' -> 'GLD', 'Partial Redemption of ETF5IT Securities' -> 'ETF5IT', 'ETFEMA Securities' -> 'ETFEMA'). If it is a general news article, note programme without an equity ticker, or JSE exchange notice, keep 'JSE'.

Return STRICT JSON:
{
  "results": [
    {
      "idx": 0,
      "category": "<exact string from 1..16>",
      "price_sensitive": true,
      "confidence": 0.95,
      "sentiment": "Positive" | "Neutral" | "Negative",
      "resolved_ticker": "NPN",
      "issuer_type": "company" | "etf" | "debt_vehicle" | "market_news",
      "rationale": "Concise 1-sentence regulatory justification."
    }
  ]
}`;

function makeCacheKey(headline, ticker = '') {
    const normHl = String(headline || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const normTk = String(ticker || '').trim().toUpperCase();
    return crypto.createHash('sha256').update(`${normTk}||${normHl}`, 'utf8').digest('hex').slice(0, 24);
}

function makeHeadlineOnlyKey(headline) {
    const normHl = String(headline || '').trim().toLowerCase().replace(/\s+/g, ' ');
    return 'hl_' + crypto.createHash('sha256').update(normHl, 'utf8').digest('hex').slice(0, 24);
}

function normalizeCategory(rawCat) {
    if (!rawCat) return 'Other or unclassified announcements';
    const cleaned = String(rawCat).trim();
    if (VALID_EVENT_SET.has(cleaned)) return cleaned;
    const direct = CANONICAL_LOOKUP.get(cleaned.toLowerCase());
    if (direct) return direct;
    for (const valid of VALID_EVENT_CATEGORIES) {
        if (valid.toLowerCase().includes(cleaned.toLowerCase()) || cleaned.toLowerCase().includes(valid.toLowerCase())) {
            return valid;
        }
    }
    return 'Other or unclassified announcements';
}

function loadKnownTickersSet() {
    const known = new Set([
        'NPN', 'PRX', 'FSR', 'SBK', 'CPI', 'ABG', 'NED', 'SLM', 'DSY', 'OUT', 'OMU', 'INL', 'INP',
        'SNT', 'MTM', 'QLT', 'N91', 'CML', 'RMH', 'KST', 'FGL', 'JSE', 'AGL', 'GFI', 'HAR', 'ARI',
        'ANG', 'AMS', 'IMP', 'NPH', 'SSW', 'GLN', 'BHP', 'KIO', 'EXX', 'S32', 'DRD', 'PAN', 'THA',
        'SOL', 'ISO', 'MKR', 'GCT', 'SKA', 'WEZ', 'MTN', 'VOD', 'TKG', 'BLU', 'MCG', 'SHP', 'CLS',
        'BID', 'PIK', 'LEW', 'BTI', 'MRP', 'WHL', 'TFG', 'TRU', 'PPH', 'SPP', 'TBS', 'AVI', 'ANH',
        'TSG', 'GRT', 'NRP', 'RDF', 'VKE', 'ATT', 'SRE', 'HYP', 'EQU', 'FFB', 'EMI', 'SAC', 'MSP',
        'SSS', 'SRI', 'PHP', 'BVT', 'MNP', 'SAP', 'BAW', 'WBO', 'RBX', 'KAP', 'SPG', 'HLM', 'MPT',
        'IVT', 'ART', 'APN', 'NTC', 'LHC', 'ADC', 'DTC', 'BYI', 'IOC', 'KRO', 'ISA', 'XII', 'REM',
        'RNI', 'HCI', 'ETFGLD', 'ETF5IT', 'ETFEMA', 'ETFBND', 'ETFPLT', 'ETFPLD', 'ETFT40', 'ETF500',
        'STX40', 'STXRES', 'STXFIN', 'STXIND', 'STXPRO', 'STXDIV', 'STXWDM', 'STXNDQ', 'STX500',
        'STXGVI', 'STXILB', 'STXEMG', 'STXCHN', 'STXTRA', 'SYG500', 'SYGWD', 'SYG4IR', 'SYGEMF',
        'SYGP', 'GLD', 'CSPROP', 'GLODIV', 'CSP500'
    ]);
    try {
        const etfDataPath = path.join(ANALYZER_ROOT, 'data.js');
        if (fs.existsSync(etfDataPath)) {
            const sb = {};
            vm.createContext(sb);
            vm.runInContext(fs.readFileSync(etfDataPath, 'utf8') + '\n_etfs = etfs;', sb, { timeout: 3000 });
            (sb._etfs || []).forEach(e => {
                if (e && e.ticker) known.add(String(e.ticker).trim().toUpperCase());
            });
        }
    } catch (_) {}
    try {
        const holdJson = path.join(ANALYZER_ROOT, 'etf_database_holdings.json');
        if (fs.existsSync(holdJson)) {
            const rows = JSON.parse(fs.readFileSync(holdJson, 'utf8'));
            if (Array.isArray(rows)) {
                rows.forEach(r => {
                    const t = r.etf_ticker || r.ticker;
                    if (t) known.add(String(t).trim().toUpperCase());
                });
            }
        }
    } catch (_) {}
    return known;
}

function loadCache() {
    if (!fs.existsSync(CACHE_FILE_PATH)) return {};
    try {
        const raw = JSON.parse(fs.readFileSync(CACHE_FILE_PATH, 'utf8'));
        return (raw && typeof raw === 'object') ? (raw.entries || raw) : {};
    } catch (_) {
        return {};
    }
}

function saveCache(entries) {
    const tmpPath = CACHE_FILE_PATH + '.tmp';
    const payload = {
        updated_at: new Date().toISOString(),
        taxonomy_version: '2.0-llm',
        total_cached: Object.keys(entries).length,
        entries
    };
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmpPath, CACHE_FILE_PATH);
}

async function callOpenAiBatch(batch) {
    const apiKey = (process.env.OPENAI_API_KEY || '').trim();
    if (!apiKey) return null;
    const model = (process.env.SENS_OPENAI_MODEL || 'gpt-4.1-mini').trim();

    const announcements = batch.map((item, idx) => ({
        idx,
        ticker: item.ticker || '',
        source: item.source || 'JSE SENS',
        headline: String(item.headline || '').slice(0, 300),
        excerpt: String(item.body_text || '').slice(0, 320)
    }));

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 45000);
    try {
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`
            },
            body: JSON.stringify({
                model,
                temperature: 0,
                response_format: { type: 'json_object' },
                messages: [
                    { role: 'system', content: LLM_SYSTEM_PROMPT },
                    { role: 'user', content: JSON.stringify({ announcements }) }
                ]
            }),
            signal: ctrl.signal
        });
        clearTimeout(timer);
        if (!res.ok) {
            const errTxt = await res.text();
            throw new Error(`OpenAI HTTP ${res.status}: ${errTxt.slice(0, 180)}`);
        }
        const data = await res.json();
        const content = data?.choices?.[0]?.message?.content;
        const parsed = JSON.parse(content);
        const list = Array.isArray(parsed) ? parsed : parsed?.results;
        if (Array.isArray(list)) return { results: list, modelLabel: `OpenAI ${model}` };
        return null;
    } finally {
        clearTimeout(timer);
    }
}

async function callGeminiBatch(batch) {
    const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
    if (!apiKey) return null;
    const model = (process.env.SENS_GEMINI_MODEL || 'gemini-3.8-flash').trim();

    const announcements = batch.map((item, idx) => ({
        idx,
        ticker: item.ticker || '',
        source: item.source || 'JSE SENS',
        headline: String(item.headline || '').slice(0, 300),
        excerpt: String(item.body_text || '').slice(0, 320)
    }));

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 45000);
    try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{ parts: [{ text: `${LLM_SYSTEM_PROMPT}\n\nINPUT ANNOUNCEMENTS:\n${JSON.stringify({ announcements })}` }] }],
                generationConfig: { responseMimeType: 'application/json', temperature: 0 }
            }),
            signal: ctrl.signal
        });
        clearTimeout(timer);
        if (!res.ok) {
            const errTxt = await res.text();
            throw new Error(`Gemini HTTP ${res.status}: ${errTxt.slice(0, 180)}`);
        }
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        const parsed = JSON.parse(text);
        const list = Array.isArray(parsed) ? parsed : parsed?.results;
        if (Array.isArray(list)) return { results: list, modelLabel: `Gemini ${model}` };
        return null;
    } finally {
        clearTimeout(timer);
    }
}

async function invokeLlmWithRetry(batch, maxRetries = 2) {
    const providers = (process.env.SENS_PREFERRED_LLM || '').toLowerCase() === 'gemini'
        ? [callGeminiBatch, callOpenAiBatch]
        : [callOpenAiBatch, callGeminiBatch];

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        for (const fn of providers) {
            try {
                const out = await fn(batch);
                if (out && Array.isArray(out.results) && out.results.length > 0) {
                    return out;
                }
            } catch (err) {
                if (attempt === maxRetries) {
                    console.warn(`[llm-taxonomy] Provider notice (${fn.name}): ${err.message}`);
                }
            }
        }
        if (attempt < maxRetries) {
            await new Promise(r => setTimeout(r, 800 * (attempt + 1)));
        }
    }
    return null;
}

/**
 * Classifies an array of SENS story objects in-place and updates the persistent cache.
 * Used both for bulk current dataset classification and for future daily_scanner.js runs.
 */
async function classifyStoriesWithLlm(stories, options = {}) {
    const {
        forceLlm = false,
        batchSize = 35,
        concurrency = 6,
        onProgress = null
    } = options;

    const cache = loadCache();
    const knownTickers = loadKnownTickersSet();
    const uncachedMap = new Map();

    for (const s of stories) {
        const hl = String(s.title || s.headline || '').trim();
        const bt = String(s.content || s.body_text || s.summary || '').trim();
        const tk = String(s.companyTicker || s.ticker || '').trim().toUpperCase();
        const ckey = makeCacheKey(hl, tk);
        const hlKey = makeHeadlineOnlyKey(hl);

        const existing = !forceLlm ? (cache[ckey] || cache[hlKey]) : null;
        if (!existing || !VALID_EVENT_SET.has(existing.category)) {
            if (!uncachedMap.has(hlKey)) {
                uncachedMap.set(hlKey, {
                    ckey,
                    hlKey,
                    headline: hl,
                    body_text: bt,
                    ticker: tk,
                    source: s.sourceName || s.source || 'JSE SENS'
                });
            }
        }
    }

    const pending = Array.from(uncachedMap.values());
    let newlyClassifiedCount = 0;

    if (pending.length > 0) {
        const batches = [];
        for (let i = 0; i < pending.length; i += batchSize) {
            batches.push(pending.slice(i, i + batchSize));
        }

        console.log(`[llm-taxonomy] Classifying ${pending.length} unique SENS announcements across ${batches.length} LLM batch(es) (concurrency=${concurrency})...`);

        let completedBatches = 0;
        let cursor = 0;

        async function worker() {
            while (true) {
                const bIdx = cursor++;
                if (bIdx >= batches.length) break;
                const batch = batches[bIdx];
                const out = await invokeLlmWithRetry(batch);
                completedBatches++;

                if (out && out.results) {
                    const idxMap = new Map();
                    out.results.forEach(r => {
                        if (r && typeof r.idx === 'number') idxMap.set(r.idx, r);
                    });

                    const nowIso = new Date().toISOString();
                    batch.forEach((src, i) => {
                        const r = idxMap.get(i);
                        if (!r) return;
                        const category = normalizeCategory(r.category);
                        let confidence = Number(r.confidence);
                        if (isNaN(confidence)) confidence = 0.92;
                        confidence = Math.min(1.0, Math.max(0.0, confidence));
                        if (category === 'Other or unclassified announcements') {
                            confidence = Math.min(confidence, 0.45);
                        }

                        let sentiment = String(r.sentiment || 'Neutral').trim();
                        sentiment = sentiment.charAt(0).toUpperCase() + sentiment.slice(1).toLowerCase();
                        if (!['Positive', 'Neutral', 'Negative'].includes(sentiment)) {
                            sentiment = 'Neutral';
                        }

                        const resolvedTicker = String(r.resolved_ticker || src.ticker || '').trim().toUpperCase();
                        const entry = {
                            category,
                            confidence: Number(confidence.toFixed(2)),
                            price_sensitive: category === 'Other or unclassified announcements' ? false : Boolean(r.price_sensitive),
                            sentiment,
                            resolved_ticker: resolvedTicker,
                            issuer_type: String(r.issuer_type || 'company').trim().toLowerCase(),
                            rationale: String(r.rationale || '').trim(),
                            model: out.modelLabel,
                            provenance: `LLM Taxonomy Classifier (${out.modelLabel})`,
                            classified_at: nowIso
                        };

                        cache[src.ckey] = entry;
                        cache[src.hlKey] = entry;
                        if (resolvedTicker) {
                            cache[makeCacheKey(src.headline, resolvedTicker)] = entry;
                        }
                        newlyClassifiedCount++;
                    });
                }

                if (completedBatches % 5 === 0 || completedBatches === batches.length) {
                    saveCache(cache);
                    if (onProgress) onProgress(completedBatches, batches.length, newlyClassifiedCount);
                    else console.log(`[llm-taxonomy] Progress: ${completedBatches}/${batches.length} batches (${newlyClassifiedCount}/${pending.length} classified)`);
                }
            }
        }

        const workers = Array.from({ length: Math.min(concurrency, batches.length) }, () => worker());
        await Promise.all(workers);
        saveCache(cache);
    }

    // Enrich stories in-place from verified LLM cache
    let enrichedCount = 0;
    let tickersHealedCount = 0;

    for (const s of stories) {
        const hl = String(s.title || s.headline || '').trim();
        const rawTk = String(s.companyTicker || s.ticker || '').trim().toUpperCase();
        const ckey = makeCacheKey(hl, rawTk);
        const hlKey = makeHeadlineOnlyKey(hl);
        const entry = cache[ckey] || cache[hlKey];
        if (!entry) continue;

        s.taxonomyCategory = entry.category;
        s.priceSensitive = Boolean(entry.price_sensitive);
        s.classificationConfidence = entry.confidence;
        s.classificationRationale = entry.rationale || '';
        s.classificationProvenance = entry.provenance || 'LLM Taxonomy Classifier';

        if (entry.sentiment && ['Positive', 'Neutral', 'Negative'].includes(entry.sentiment)) {
            s.sentiment = entry.sentiment;
            if (entry.sentiment === 'Positive' && (typeof s.sentimentScore !== 'number' || s.sentimentScore <= 0)) {
                s.sentimentScore = 0.65;
            } else if (entry.sentiment === 'Negative' && (typeof s.sentimentScore !== 'number' || s.sentimentScore >= 0)) {
                s.sentimentScore = -0.65;
            } else if (entry.sentiment === 'Neutral') {
                s.sentimentScore = 0.0;
            }
        }

        // Heal generic "JSE" ticker if LLM resolved a verified listed corporate or ETF ticker
        if ((!rawTk || rawTk === 'JSE') && entry.resolved_ticker && entry.resolved_ticker !== 'JSE') {
            const cand = entry.resolved_ticker.toUpperCase();
            if (knownTickers.has(cand)) {
                s.companyTicker = cand;
                cache[makeCacheKey(hl, cand)] = entry;
                tickersHealedCount++;
            }
        }
        enrichedCount++;
    }

    if (tickersHealedCount > 0) {
        saveCache(cache);
    }

    return {
        totalStories: stories.length,
        newlyClassifiedCount,
        enrichedCount,
        tickersHealedCount,
        totalCached: Object.keys(cache).length
    };
}

const CANONICAL_BENCHMARK_ITEMS = [
    { companyTicker: 'NPN', title: 'Audited Annual Consolidated Financial Results for the Year Ended 31 March 2026', content: 'Naspers delivered solid operational momentum across its core consolidated ecommerce portfolio, with revenue climbing 14% to $6.8bn and consolidated ecommerce trading profit reaching $480m.' },
    { companyTicker: 'FSR', title: 'Declaration of Ordinary Cash Dividend and Gross Final Dividend Distribution Rate', content: 'FirstRand board declared a gross final dividend of 215.0 cents per ordinary share for the period ended 30 June 2026, payable to shareholders registered on 21 August 2026.' },
    { companyTicker: 'GFI', title: 'Trading Statement for the Six Months Ended 30 June 2026 — HEPS Expected to Increase by up to 28%', content: 'Gold Fields advises that headline earnings per share (HEPS) for the six months ended 30 June 2026 are expected to range between $0.62 and $0.68 per share, representing an increase of 24% to 28%.' },
    { companyTicker: 'AGL', title: 'Firm Intention Announcement Regarding Strategic Portfolio Reorganization and Demerger', content: 'Anglo American plc announces a comprehensive simplification strategy focused on core copper, premium iron ore, and crop nutrients, alongside the planned demerger of its steelmaking coal and platinum interests.' },
    { companyTicker: 'CPI', title: 'Reviewed Condensed Interim Financial Results for the Half-Year Ended 31 August 2026', content: 'Capitec reported headline earnings growth of 25% to R6.4bn, driven by client adoption of digital value-added payment channels and active banking customer expansion to 23.2 million.' },
    { companyTicker: 'SBK', title: 'Changes to Directorate — Appointment of Independent Non-Executive Director', content: 'In accordance with section 3.59 of the JSE Listings Requirements, Standard Bank Group announces the appointment of Ms. Thandiwe Nkabinde as an independent non-executive director with effect from 1 November 2026.' },
    { companyTicker: 'MTN', title: 'Operational Update for the Quarter Ended 30 September 2026 and FinTech Ecosystem Expansion', content: 'MTN Group service revenue grew 11.4% in constant currency terms, underpinned by data traffic growth of 31% and Mobile Money (MoMo) transaction volume reaching $81.2bn.' },
    { companyTicker: 'SOL', title: 'Cautionary Announcement Regarding Decarbonization Feedstock Joint Venture Negotiations', content: 'Shareholders are advised that Sasol has entered into exclusive negotiations regarding a strategic sustainable aviation fuel (SAF) and green hydrogen partnership at Secunda. Shareholders are advised to exercise caution.' },
    { companyTicker: 'SHP', title: 'Audited Annual Results for the 52 Weeks Ended 28 June 2026 and Ordinary Cash Dividend Declaration', content: 'Shoprite Supermarkets recorded total sale of merchandise growth of 12.0% to R240.7bn. Diluted headline earnings per share increased by 7.2%, and a final dividend of 448 cents was declared.' },
    { companyTicker: 'GRT', title: 'Notice of General Repurchase of Ordinary Shares on the Open Market', content: 'Growthpoint Properties announces that it has acquired 14,250,000 ordinary shares under the general authority granted by shareholders, representing 0.42% of issued share capital.' }
];

async function runCliClassifyAll() {
    const force = process.argv.includes('--force');
    console.log('======================================================================');
    console.log('  JSE SENS LLM CONTROLLED TAXONOMY CLASSIFIER — FULL DATASET RUN');
    console.log('======================================================================');

    let newsStories = [];
    try {
        const res = await fetch(SENS_API_URL);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        newsStories = await res.json();
        console.log(`[llm-taxonomy] Fetched ${newsStories.length} current SENS announcements from ${SENS_API_URL}`);
    } catch (err) {
        console.warn(`[llm-taxonomy] Could not fetch ${SENS_API_URL} (${err.message}); classifying benchmark announcements.`);
    }

    // Classify canonical benchmark notices + all live SENS stories
    const allItems = [...CANONICAL_BENCHMARK_ITEMS.map(x => ({ ...x })), ...newsStories];
    const summary = await classifyStoriesWithLlm(allItems, {
        forceLlm: force,
        batchSize: 35,
        concurrency: 6
    });

    console.log(`[llm-taxonomy] Persisted ${summary.totalCached} verified LLM classifications to ${CACHE_FILE_PATH}`);

    // Print taxonomy distribution across the dataset
    const dist = {};
    let psTrue = 0;
    for (const s of newsStories) {
        const cat = s.taxonomyCategory || 'Other or unclassified announcements';
        dist[cat] = (dist[cat] || 0) + 1;
        if (s.priceSensitive) psTrue++;
    }

    console.log('\n--- LLM TAXONOMY DISTRIBUTION (CURRENT SENS DATASET) ---');
    Object.entries(dist)
        .sort((a, b) => b[1] - a[1])
        .forEach(([cat, cnt]) => {
            const pct = ((cnt / Math.max(1, newsStories.length)) * 100).toFixed(1);
            console.log(`  • ${cat.padEnd(45)} ${String(cnt).padStart(5)}  (${pct}%)`);
        });
    console.log(`\n  Price-Sensitive: ${psTrue} | Standard: ${newsStories.length - psTrue}`);
    console.log(`  Newly LLM-classified: ${summary.newlyClassifiedCount} | Tickers healed from 'JSE': ${summary.tickersHealedCount}`);
    console.log('======================================================================');
}

if (require.main === module) {
    runCliClassifyAll().catch(err => {
        console.error('[llm-taxonomy] Fatal error:', err);
        process.exit(1);
    });
}

module.exports = {
    VALID_EVENT_CATEGORIES,
    makeCacheKey,
    makeHeadlineOnlyKey,
    classifyStoriesWithLlm
};
