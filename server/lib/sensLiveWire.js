/**
 * server/lib/sensLiveWire.js
 * Unified JSE SENS Live Wire Ingestion Engine — exact port of the method used in
 * `jse ai agents` (backend/app/intelligence/sens.py :: SensIntelligenceService).
 *
 * Pulls official continuous JSE SENS disclosures via:
 *   1. Primary live wire:   Moneyweb JSE SENS (https://www.moneyweb.co.za/mny_sens/ + pages)
 *                           with concurrent detail-page excerpt enrichment.
 *   2. Secondary live wire: Sharenet JSE SENS (https://www.sharenet.co.za/v3/sens.php)
 *                           to capture any filings missed by Moneyweb or during throttling.
 *
 * Features:
 *   - Canonical headline normalization & deduplication across wires (prefers richer Moneyweb excerpt)
 *   - Pro 3.0 13-category event classification, financial impact & 0-100 materiality scoring
 *   - Dividend notice parsing (cents/share, LDT, Ex-Date, Record Date, Payment Date)
 *   - Persistent local JSON archive (`cached_sens_live.json`) with OneDrive-safe atomic write
 *   - Automatic staleness guard (ensureFreshSens) with cooldown & single-flight lock
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const CACHE_FILE_PATH = path.join(ROOT_DIR, 'cached_sens_live.json');

const SENS_HTTP_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
};

const AUTO_REFRESH_COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes (matches jse ai agents _AUTO_SENS_COOLDOWN_SEC)
const DEFAULT_MAX_AGE_HOURS = 6;                 // Auto-refresh when older than 6 hours
const MAX_STORED_FILINGS = 600;

let _memArchive = null;        // { stories: [...], meta: {...} }
let _lastAutoSyncAt = 0;
let _inFlightRefresh = null;

// ─── HTML Entity & Text Helpers ──────────────────────────────────────────

const HTML_NAMED_ENTITIES = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&nbsp;': ' ',
    '&ndash;': '–',
    '&mdash;': '—',
    '&lsquo;': "'",
    '&rsquo;': "'",
    '&ldquo;': '"',
    '&rdquo;': '"',
    '&hellip;': '...',
    '&pound;': '£',
    '&euro;': '€'
};

function decodeHtmlEntities(str) {
    if (!str) return '';
    return String(str)
        .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
            const code = parseInt(hex, 16);
            return Number.isFinite(code) ? String.fromCodePoint(code) : '';
        })
        .replace(/&#(\d+);/g, (_, dec) => {
            const code = parseInt(dec, 10);
            return Number.isFinite(code) ? String.fromCodePoint(code) : '';
        })
        .replace(/&[a-zA-Z]+;/g, (ent) => HTML_NAMED_ENTITIES[ent.toLowerCase()] ?? ent);
}

function stripHtmlTags(raw) {
    return decodeHtmlEntities(String(raw || '').replace(/<[^>]+>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Exact equivalent of SensIntelligenceService._normalize_headline_key in jse ai agents.
 * Unifies unicode dashes/hyphens and punctuation so Moneyweb (–) and Sharenet (-) deduplicate cleanly.
 */
function normalizeHeadlineKey(headline) {
    const raw = String(headline || '').trim().toLowerCase();
    const cleaned = raw
        .replace(/[\u2010-\u2015\u2212\-:;|/]+/g, ' ')
        .replace(/[^a-z0-9\s]/g, '');
    return cleaned.split(/\s+/).filter(Boolean).join(' ');
}

// ─── Pro 3.0 Classification, Impact & Materiality (exact port of sens.py) ─

const PRO30_CATEGORY_RULES = [
    ['Cautionary Announcements', ['cautionary', 'renewal of cautionary', 'withdrawal of cautionary']],
    ['Litigation', ['litigation', 'lawsuit', 'arbitration', 'class action', 'summons']],
    ['Regulatory Developments', [
        'trp121', 'beneficial interest', 'competition commission', 'tribunal',
        'sarb', 'fsca', 'regulatory', 'censure', 'availability of', 'information statement',
        'interest payment', 'listing of new financial instrument', 'listing of additional',
        'b-bbee', 'compliance report', 'annual general meeting', 'agm', 'no change statement'
    ]],
    ['Director Dealings', [
        'dealing in securities', 'dealings in securities', 'persons discharging managerial',
        'pdmr', 'prescribed officer', 'director dealing', 'share awards', 'forfeitable',
        'vesting of shares', 'off-market', 'on-market acquisition'
    ]],
    ['Board Changes', [
        'board change', 'change to the board', 'change in board', 'appointment of',
        'resignation of', 'retirement of', 'change in debt officer', 'company secretary',
        'chief executive', 'chief financial', 'ceo', 'cfo', 'chairperson', 'directorate'
    ]],
    ['Dividends', ['dividend', 'cash distribution', 'special distribution', 'scrip distribution', 'last day to trade']],
    ['Trading Statements', ['trading statement', 'trading update', 'heps', 'headline earnings', 'eps guidance']],
    ['Capital Raisings', ['rights offer', 'bookbuild', 'capital raising', 'share placement', 'issue of shares', 'bond issue', 'note programme']],
    ['Acquisitions', ['acquisition', 'acquires', 'bolt-on', 'merger', 'takeover', 'offer to acquire']],
    ['Disposals', ['disposal', 'divestment', 'sale of', 'sell-down']],
    ['Restructuring', ['repurchase', 'buyback', 'buy-back', 'demerger', 'unbundling', 'spin-off', 'restructuring', 'odd-lot', 'scheme of arrangement']],
    ['Results', ['interim results', 'annual results', 'financial results', 'reviewed results', 'audited results', 'condensed consolidated', 'earnings']],
    ['Operational Developments', ['operational update', 'production update', 'production report', 'sales update', 'quarterly update']]
];

function classifySensCategory(headline, summary = '') {
    const blob = `${headline || ''} ${summary || ''}`.toLowerCase();
    for (const [cat, keywords] of PRO30_CATEGORY_RULES) {
        if (keywords.some(kw => blob.includes(kw))) return cat;
    }
    return 'Operational Developments';
}

function classifyImpact(headline, summary = '') {
    const text = `${headline || ''} ${summary || ''}`.toLowerCase();
    const strongPos = ['increase by between 4', 'increase by more than', 'record', 'exceed', 'highly positive', '63%', '55%'];
    const pos = ['dividend', 'increase', 'growth', 'acquisition of shares', 'buyback', 'expansion', 'robust', 'milestone', 'surplus'];
    const strongNeg = ['decrease by more than 20%', 'contraction', 'loss', 'cautionary', 'default', 'suspension', 'censure'];
    const neg = ['decline', 'weakness', 'headwind', 'appeal', 'tribunal', 'delay', 'decrease', 'pressure'];

    if (strongNeg.some(k => text.includes(k))) return 'Highly Negative';
    if (strongPos.some(k => text.includes(k))) return 'Highly Positive';
    const posHits = pos.reduce((acc, k) => acc + (text.includes(k) ? 1 : 0), 0);
    const negHits = neg.reduce((acc, k) => acc + (text.includes(k) ? 1 : 0), 0);
    if (posHits > negHits) return 'Positive';
    if (negHits > posHits) return 'Negative';
    return 'Neutral';
}

function impactToSentiment(financialImpact) {
    const low = String(financialImpact || '').toLowerCase();
    if (low.includes('positive')) return 'Positive';
    if (low.includes('negative')) return 'Negative';
    return 'Neutral';
}

function computeMaterialityScore(category, financialImpact, headline, summary = '') {
    const cat = String(category || '').toLowerCase();
    const imp = String(financialImpact || '').toLowerCase();
    const text = `${headline || ''} ${summary || ''}`.toLowerCase();

    const catWeights = {
        'cautionary announcement': 82,
        'cautionary announcements': 82,
        'litigation': 80,
        'regulatory developments': 79,
        'trading statement': 78,
        'trading statements': 78,
        'capital raisings': 77,
        'acquisitions': 76,
        'disposals': 75,
        'restructuring': 75,
        'corporate action': 74,
        'results': 72,
        'financial results': 72,
        'board changes': 66,
        'dividend': 62,
        'dividends': 62,
        'director dealings': 58,
        'production update': 55,
        'operational update': 52,
        'operational developments': 56
    };
    let score = catWeights[cat] ?? 50;
    if (imp.includes('highly positive') || imp.includes('highly negative')) score += 14;
    else if (imp.includes('positive') || imp.includes('negative')) score += 6;

    if (['heps', 'rights offer', 'acquisition', 'demerger', 'buyback', 'tribunal', 'censure', 'suspension', 'litigation'].some(k => text.includes(k))) {
        score += 6;
    }
    if (['45%', '50%', '55%', '63%', 'billion', 'r4 billion', 'r750m'].some(k => text.includes(k))) {
        score += 4;
    }

    const finalScore = Math.max(10, Math.min(98, Math.round(score)));
    const tier = finalScore >= 85 ? 'Critical' : (finalScore >= 70 ? 'High' : (finalScore >= 55 ? 'Moderate' : 'Routine'));
    return { score: finalScore, tier };
}

function extractCompanyNameFromHeadline(headline, ticker) {
    const raw = String(headline || '').trim();
    const sepMatch = raw.match(/^(.+?)\s+[\u2013\u2014\-]\s+/);
    if (sepMatch && sepMatch[1] && sepMatch[1].length >= 3 && sepMatch[1].length <= 90) {
        return sepMatch[1].trim();
    }
    return ticker || 'JSE Issuer';
}

function extractDividendMeta(headline, summary, pubDateIso) {
    const blob = `${headline || ''} ${summary || ''}`;
    if (!/\b(dividend|cash distribution|distribution declaration)\b/i.test(blob)) return null;

    let amountCents = null;
    const centsMatch = blob.match(/(?:gross\s+)?(?:final|interim|special|ordinary|cash)?\s*(?:dividend|distribution)[^.\n]{0,80}?(\d+(?:[.,]\d+)?)\s*cents/i)
        || blob.match(/(\d+(?:[.,]\d+)?)\s*cents\s+per\s+(?:ordinary\s+)?(?:share|unit|participatory)/i)
        || blob.match(/\bR\s*(\d+\.\d{2,4})\s+per\s+(?:ordinary\s+)?(?:share|unit)/i);

    if (centsMatch) {
        const rawVal = parseFloat(centsMatch[1].replace(',', '.'));
        if (Number.isFinite(rawVal) && rawVal > 0) {
            amountCents = /\bR\s*\d+\.\d+/i.test(centsMatch[0]) ? +(rawVal * 100).toFixed(2) : rawVal;
        }
    }
    if (!amountCents) return null;

    const parseDateToken = (m) => {
        if (!m || !m[1]) return null;
        const d = new Date(m[1].trim());
        return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
    };

    const declDate = (pubDateIso || new Date().toISOString()).slice(0, 10);
    const ldt = parseDateToken(blob.match(/last\s+day\s+to\s+trade[^:\n]{0,25}[:\s]+(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}|\d{4}-\d{2}-\d{2})/i));
    const exDate = parseDateToken(blob.match(/(?:ex[-\s]?dividend|shares\s+trade\s+ex)[^:\n]{0,25}[:\s]+(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}|\d{4}-\d{2}-\d{2})/i));
    const recordDate = parseDateToken(blob.match(/record\s+date[^:\n]{0,20}[:\s]+(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}|\d{4}-\d{2}-\d{2})/i));
    const paymentDate = parseDateToken(blob.match(/payment\s+date[^:\n]{0,20}[:\s]+(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}|\d{4}-\d{2}-\d{2})/i));

    const type = /\bspecial\b/i.test(blob)
        ? 'Special'
        : (/\binterim\b/i.test(blob) ? 'Interim' : (/\bquarterly\b/i.test(blob) ? 'Quarterly' : 'Final'));

    return {
        type,
        amountCents,
        declarationDate: declDate,
        ldt: ldt || declDate,
        exDate: exDate || ldt || declDate,
        recordDate: recordDate || exDate || declDate,
        paymentDate: paymentDate || recordDate || declDate
    };
}

// ─── Live Wire Fetchers (Moneyweb Primary + Sharenet Secondary) ──────────

async function fetchHtml(url, timeoutMs = 10000) {
    const res = await fetch(url, {
        headers: SENS_HTTP_HEADERS,
        signal: AbortSignal.timeout(timeoutMs)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return await res.text();
}

/**
 * Primary live wire: Moneyweb JSE SENS (https://www.moneyweb.co.za/mny_sens/ + pages).
 * Mirrors SensIntelligenceService._fetch_moneyweb_sens() in jse ai agents.
 */
async function fetchMoneywebSens(pages = 3, timeoutMs = 10000) {
    const items = [];
    const seenUrls = new Set();
    const totalPages = Math.max(1, Number(pages) || 3);

    for (let page = 1; page <= totalPages; page++) {
        const url = page === 1
            ? 'https://www.moneyweb.co.za/mny_sens/'
            : `https://www.moneyweb.co.za/mny_sens/page/${page}/`;
        let body = '';
        try {
            body = await fetchHtml(url, timeoutMs);
        } catch (err) {
            console.warn(`[sens-live-wire] Moneyweb page ${page} notice: ${err.message}`);
            break;
        }

        const rows = body.split(/<div\s+class="sens-row"[^>]*>/i).slice(1);
        if (rows.length === 0) break;

        for (const row of rows) {
            const tm = row.match(/<time[^>]+datetime="([^"]+)"/i);
            const tkM = row.match(/click-a-company\/([A-Z0-9]+)\//i);
            const aM = row.match(/href="(https:\/\/www\.moneyweb\.co\.za\/mny_sens\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
            if (!aM) continue;

            const link = aM[1].trim();
            if (seenUrls.has(link)) continue;
            seenUrls.add(link);

            const ticker = tkM ? tkM[1].toUpperCase().trim() : '';
            if (!ticker) continue;

            const headline = stripHtmlTags(aM[2]);
            if (!headline) continue;

            let pubDate = null;
            if (tm && tm[1]) {
                const parsed = new Date(tm[1].trim());
                if (!isNaN(parsed.getTime())) pubDate = parsed;
            }

            items.push({
                ticker,
                headline,
                publishedDt: pubDate,
                url: link,
                wire: 'Moneyweb JSE SENS'
            });
        }
    }
    return items;
}

/**
 * Concurrently extracts clean summary excerpt from a Moneyweb SENS detail page.
 * Mirrors SensIntelligenceService._fetch_moneyweb_excerpt() in jse ai agents.
 */
async function fetchMoneywebExcerpt(url, timeoutMs = 6000) {
    let body = '';
    try {
        body = await fetchHtml(url, timeoutMs);
    } catch (_) {
        return null;
    }

    const skipTerms = ['cookie', 'subscribe', 'sign in', 'newsletter', 'all rights reserved', 'disclaimer'];
    const useful = [];
    const pRegex = /<p[^>]*>([\s\S]*?)<\/p>/gi;
    let m;
    while ((m = pRegex.exec(body)) !== null) {
        const txt = stripHtmlTags(m[1]);
        const low = txt.toLowerCase();
        if (txt.length < 45 || skipTerms.some(st => low.includes(st))) continue;
        if (!useful.includes(txt)) useful.push(txt);
        if (useful.join(' ').length >= 360 || useful.length >= 2) break;
    }
    if (useful.length > 0) {
        return useful.join(' ').slice(0, 600);
    }

    const meta = body.match(/<meta[^>]+name="description"[^>]+content="([^"]+)"/i);
    if (meta && meta[1]) {
        const mTxt = decodeHtmlEntities(meta[1]).replace(/\s+/g, ' ').trim();
        if (mTxt.length >= 35) return mTxt.slice(0, 480);
    }
    return null;
}

const MONTH_MAP = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
    jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
};

function parseSharenetDate(raw) {
    // Format: "12:38 - 26 Nov 2026"
    const m = String(raw || '').trim().match(/(\d{2}):(\d{2})\s*-\s*(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})/);
    if (!m) return null;
    const [, hh, mm, dd, monStr, yyyy] = m;
    const mon = MONTH_MAP[monStr.toLowerCase()];
    if (mon === undefined) return null;
    // Sharenet timestamps are SAST (UTC+2)
    const dt = new Date(Date.UTC(Number(yyyy), mon, Number(dd), Number(hh) - 2, Number(mm), 0));
    return isNaN(dt.getTime()) ? null : dt;
}

/**
 * Secondary live wire: Sharenet JSE SENS (https://www.sharenet.co.za/v3/sens.php).
 * Mirrors SensIntelligenceService._fetch_sharenet_sens() in jse ai agents.
 */
async function fetchSharenetSens(timeoutMs = 10000) {
    let body = '';
    try {
        body = await fetchHtml('https://www.sharenet.co.za/v3/sens.php', timeoutMs);
    } catch (err) {
        console.warn(`[sens-live-wire] Sharenet notice: ${err.message}`);
        return [];
    }

    const trs = body.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
    const items = [];
    for (const tr of trs) {
        const mDate = tr.match(/(\d{2}:\d{2}\s*-\s*\d{1,2}\s+[A-Za-z]{3}\s+\d{4})/);
        const mCode = tr.match(/quickshare\.php\?scode=([A-Z0-9]+)/i);
        const mHl = tr.match(/href="(\/v3\/sens_display\.php[^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
        if (!mDate || !mCode || !mHl) continue;

        const ticker = mCode[1].toUpperCase().trim();
        const headline = stripHtmlTags(mHl[2]);
        if (!ticker || !headline) continue;

        items.push({
            ticker,
            headline,
            publishedDt: parseSharenetDate(mDate[1]),
            url: `https://www.sharenet.co.za${mHl[1]}`,
            wire: 'Sharenet JSE SENS'
        });
    }
    return items;
}

async function runPool(items, concurrency, workerFn) {
    const results = new Array(items.length);
    let idx = 0;
    const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
        while (true) {
            const cur = idx++;
            if (cur >= items.length) break;
            results[cur] = await workerFn(items[cur], cur);
        }
    });
    await Promise.all(workers);
    return results;
}

// ─── Persistent Cache Helpers (Windows / OneDrive safe) ──────────────────

function loadArchiveFromDisk() {
    if (_memArchive && Array.isArray(_memArchive.stories)) return _memArchive;
    try {
        if (fs.existsSync(CACHE_FILE_PATH)) {
            const parsed = JSON.parse(fs.readFileSync(CACHE_FILE_PATH, 'utf8'));
            if (parsed && Array.isArray(parsed.stories)) {
                _memArchive = parsed;
                return _memArchive;
            }
        }
    } catch (err) {
        console.warn('[sens-live-wire] Could not read cached_sens_live.json:', err.message);
    }
    _memArchive = {
        stories: [],
        meta: {
            sources_used: [],
            synced_at: null,
            latest_published_date: null,
            daily_schedule: '07:45 & 17:15 SAST (Mon-Fri) + Every 6h'
        }
    };
    return _memArchive;
}

function saveArchiveToDisk(archive) {
    _memArchive = archive;
    const json = JSON.stringify(archive, null, 2);
    const tmpPath = `${CACHE_FILE_PATH}.tmp`;
    try {
        fs.writeFileSync(tmpPath, json, 'utf8');
        fs.renameSync(tmpPath, CACHE_FILE_PATH);
    } catch (err) {
        // Fallback for Windows / OneDrive EPERM/EBUSY atomic rename lock
        try {
            fs.writeFileSync(CACHE_FILE_PATH, json, 'utf8');
        } catch (wErr) {
            console.warn('[sens-live-wire] Failed saving cached_sens_live.json:', wErr.message);
        }
        try {
            if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch (_) {}
    }
}

function formatStoryRecord(item, summaryText, nowIso) {
    const cleanTicker = String(item.ticker || 'JSE').toUpperCase().replace(/\.JO$/i, '').trim() || 'JSE';
    const title = String(item.headline || '').trim();
    const normKey = normalizeHeadlineKey(title);
    const hash = crypto.createHash('sha256').update(`${cleanTicker}:${normKey}`).digest('hex').slice(0, 20);
    const id = `live-sens-${hash}`;

    const pubDt = (item.publishedDt instanceof Date && !isNaN(item.publishedDt.getTime()))
        ? item.publishedDt
        : new Date(nowIso);
    const pubIso = pubDt.toISOString();
    const dateOnly = pubIso.slice(0, 10);
    const dateTimeStr = pubIso.replace('T', ' ').slice(0, 19);
    const companyName = extractCompanyNameFromHeadline(title, cleanTicker);

    const summary = summaryText || (
        `Official JSE SENS continuous disclosure for ${companyName} (${cleanTicker}.JO): ${title}. ` +
        `Retrieved live from ${item.wire || 'JSE SENS Live Wire'}.`
    );

    const pro30Category = classifySensCategory(title, summary);
    const financialImpact = classifyImpact(title, summary);
    const sentiment = impactToSentiment(financialImpact);
    const materiality = computeMaterialityScore(pro30Category, financialImpact, title, summary);
    const isPriceSensitive = materiality.score >= 70 || ['Results', 'Trading Statements', 'Dividends', 'Acquisitions', 'Disposals', 'Capital Raisings', 'Cautionary Announcements', 'Restructuring'].includes(pro30Category);
    const dividend = extractDividendMeta(title, summary, pubIso);

    return {
        id,
        companyTicker: cleanTicker,
        ticker: cleanTicker,
        companyName,
        title,
        headline: title,
        summary,
        content: summary,
        date: dateOnly,
        dateTime: dateTimeStr,
        publishedAt: pubIso,
        published_date: dateTimeStr,
        timestamp: pubDt.getTime(),
        url: item.url || `https://www.moneyweb.co.za/tools-and-data/moneyweb-sens/?ticker=${encodeURIComponent(cleanTicker)}`,
        sourceName: item.wire || 'JSE SENS Live Wire',
        wire: item.wire || 'JSE SENS Live Wire',
        category: pro30Category,
        pro30Category,
        financialImpact,
        sentiment,
        isPriceSensitive,
        priceSensitive: isPriceSensitive,
        materialityScore: materiality.score,
        materialityTier: materiality.tier,
        dividend,
        isLiveWire: true,
        isDemoSeed: false,
        retrievedAt: nowIso
    };
}

// ─── Main Public API ─────────────────────────────────────────────────────

/**
 * Pull live official JSE SENS disclosures from Moneyweb (primary) + Sharenet (secondary),
 * concurrently enrich top Moneyweb excerpts, deduplicate across wires + existing archive,
 * classify into Pro 3.0 categories, and persist to cached_sens_live.json.
 */
async function refreshLiveSens(options = {}) {
    if (_inFlightRefresh) return _inFlightRefresh;

    const pages = Number(options.pages || 3);
    const enrichSummaries = Number(options.enrichSummaries ?? 18);

    _inFlightRefresh = (async () => {
        const archive = loadArchiveFromDisk();
        const now = new Date();
        const nowIso = now.toISOString();

        const sourcesUsed = [];
        const wireCandidates = [];

        const [mwItems, snItems] = await Promise.all([
            fetchMoneywebSens(pages, 10000),
            fetchSharenetSens(10000)
        ]);

        if (mwItems.length > 0) {
            sourcesUsed.push('Moneyweb JSE SENS');
            wireCandidates.push(...mwItems);
        }
        if (snItems.length > 0) {
            sourcesUsed.push('Sharenet JSE SENS');
            wireCandidates.push(...snItems);
        }

        // Index existing archive by canonical (ticker, normalized_headline)
        const byCanonicalKey = new Map();
        for (const existing of (archive.stories || [])) {
            const tk = String(existing.companyTicker || existing.ticker || 'JSE').toUpperCase();
            const key = `${tk}|${normalizeHeadlineKey(existing.title || existing.headline)}`;
            if (!byCanonicalKey.has(key)) {
                byCanonicalKey.set(key, existing);
            }
        }

        // Deduplicate incoming wire candidates (Moneyweb appears before Sharenet, so Moneyweb wins on tie)
        const freshNew = [];
        const seenInBatch = new Set();
        for (const item of wireCandidates) {
            const tk = String(item.ticker || 'JSE').toUpperCase().replace(/\.JO$/i, '').trim();
            const normHl = normalizeHeadlineKey(item.headline);
            if (!tk || !normHl) continue;
            const key = `${tk}|${normHl}`;
            if (seenInBatch.has(key)) continue;
            seenInBatch.add(key);

            const prev = byCanonicalKey.get(key);
            // Skip if already stored with an enriched summary; allow upgrading a Sharenet/fallback row if Moneyweb arrives
            const prevHasExcerpt = prev && prev.summary && !String(prev.summary).includes('Retrieved live from');
            const isMoneywebUpgrade = prev && !prevHasExcerpt && String(item.url || '').includes('moneyweb.co.za/mny_sens/');
            if (!prev || isMoneywebUpgrade) {
                freshNew.push({ item, key, isUpgrade: Boolean(isMoneywebUpgrade) });
            }
        }

        // Concurrently enrich summaries for newest Moneyweb filings (6 workers, matching sens.py ThreadPoolExecutor(6))
        const enrichTargets = freshNew
            .filter(entry => String(entry.item.url || '').includes('moneyweb.co.za/mny_sens/'))
            .slice(0, Math.max(0, enrichSummaries));

        const excerptsByUrl = new Map();
        if (enrichTargets.length > 0) {
            await runPool(enrichTargets, 6, async (entry) => {
                const excerpt = await fetchMoneywebExcerpt(entry.item.url, 6000);
                if (excerpt) excerptsByUrl.set(entry.item.url, excerpt);
            });
        }

        let inserted = 0;
        let upgraded = 0;
        for (const entry of freshNew) {
            const excerpt = excerptsByUrl.get(entry.item.url) || null;
            const rec = formatStoryRecord(entry.item, excerpt, nowIso);
            byCanonicalKey.set(entry.key, rec);
            if (entry.isUpgrade) upgraded++;
            else inserted++;
        }

        const mergedStories = Array.from(byCanonicalKey.values())
            .sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0))
            .slice(0, MAX_STORED_FILINGS);

        const latestPublished = mergedStories[0]?.dateTime || mergedStories[0]?.published_date || null;

        const nextArchive = {
            stories: mergedStories,
            meta: {
                sources_used: sourcesUsed.length > 0 ? sourcesUsed : (archive.meta?.sources_used || []),
                wire_rows_scanned: wireCandidates.length,
                inserted,
                upgraded,
                live_filings: mergedStories.length,
                latest_published_date: latestPublished,
                synced_at: nowIso,
                daily_schedule: '07:45 & 17:15 SAST (Mon-Fri) + Every 6h'
            }
        };

        saveArchiveToDisk(nextArchive);
        _lastAutoSyncAt = Date.now();

        console.log(
            `[sens-live-wire] Synced live JSE SENS (${sourcesUsed.join(' + ') || 'cache'}): ` +
            `scanned=${wireCandidates.length}, inserted=${inserted}, upgraded=${upgraded}, total=${mergedStories.length}, latest=${latestPublished || 'n/a'}`
        );

        return nextArchive;
    })().finally(() => {
        _inFlightRefresh = null;
    });

    return _inFlightRefresh;
}

/**
 * Automatic staleness guard (mirrors SensIntelligenceService.ensure_fresh_sens).
 * Returns current archive immediately if fresh; triggers live wire sync if empty or older than maxAgeHours.
 */
async function ensureFreshSens(options = {}) {
    const forceRefresh = Boolean(options.forceRefresh);
    const maxAgeHours = Number(options.maxAgeHours ?? DEFAULT_MAX_AGE_HOURS);
    const archive = loadArchiveFromDisk();

    if (forceRefresh) {
        return await refreshLiveSens({
            pages: options.pages || 3,
            enrichSummaries: options.enrichSummaries ?? 18
        });
    }

    const hasStories = Array.isArray(archive.stories) && archive.stories.length > 0;
    const syncedAtMs = archive.meta?.synced_at ? Date.parse(archive.meta.synced_at) : 0;
    const ageMs = syncedAtMs > 0 ? (Date.now() - syncedAtMs) : Infinity;
    const isStale = !hasStories || ageMs >= maxAgeHours * 3600 * 1000;

    if (!isStale) return archive;

    // Cooldown guard if we recently attempted an auto-sync
    if (hasStories && _lastAutoSyncAt > 0 && (Date.now() - _lastAutoSyncAt) < AUTO_REFRESH_COOLDOWN_MS) {
        return archive;
    }

    try {
        return await refreshLiveSens({
            pages: options.pages || (hasStories ? 2 : 3),
            enrichSummaries: options.enrichSummaries ?? (hasStories ? 10 : 18)
        });
    } catch (err) {
        console.warn('[sens-live-wire] Auto-refresh failed, serving cached archive:', err.message);
        return archive;
    }
}

function getSensStatus() {
    const archive = loadArchiveFromDisk();
    return {
        status: archive.stories.length > 0 ? 'LIVE_WIRE_ACTIVE' : 'EMPTY',
        total_filings: archive.stories.length,
        live_filings_count: archive.stories.length,
        sources_used: archive.meta?.sources_used || ['Moneyweb JSE SENS', 'Sharenet JSE SENS'],
        latest_filing_date: archive.meta?.latest_published_date || archive.stories[0]?.dateTime || null,
        last_live_sync_at: archive.meta?.synced_at || null,
        daily_schedule: archive.meta?.daily_schedule || '07:45 & 17:15 SAST (Mon-Fri) + Every 6h',
        wire_method: 'Moneyweb JSE SENS (Primary) + Sharenet JSE SENS (Secondary) + Concurrent Excerpt Enrichment'
    };
}

module.exports = {
    CACHE_FILE_PATH,
    normalizeHeadlineKey,
    classifySensCategory,
    classifyImpact,
    computeMaterialityScore,
    fetchMoneywebSens,
    fetchMoneywebExcerpt,
    fetchSharenetSens,
    refreshLiveSens,
    ensureFreshSens,
    getSensStatus,
    loadArchiveFromDisk
};
