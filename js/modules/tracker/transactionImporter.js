/**
 * js/modules/tracker/transactionImporter.js
 * Prompt 09 §7 — CSV & Excel (.xlsx / .xls) Transaction Importer,
 * Downloadable Templates & Pre-Commit Row Validator.
 *
 * Zero external CDN dependencies: parses RFC 4180 CSV, Excel SpreadsheetML (.xls/.xml),
 * and genuine OOXML .xlsx ZIP workbooks natively in both Browser (DecompressionStream)
 * and Node (zlib).
 */

import { getAllCanonicalEtfs } from "../../core/canonicalUniverse.js";

export const IMPORT_TEMPLATE_HEADERS = [
    "Date",
    "Type",
    "Ticker",
    "Quantity",
    "Price_ZAR",
    "Brokerage_Fees_ZAR",
    "Other_Costs_ZAR",
    "Amount_ZAR",
    "Notes"
];

export const VALID_TX_TYPES = new Set(["BUY", "SELL", "DIVIDEND", "DRIP", "DEPOSIT", "WITHDRAW"]);

const TYPE_ALIASES = {
    BUY: "BUY",
    PURCHASE: "BUY",
    BOUGHT: "BUY",
    SELL: "SELL",
    SALE: "SELL",
    SOLD: "SELL",
    DIVIDEND: "DIVIDEND",
    DISTRIBUTION: "DIVIDEND",
    DIV: "DIVIDEND",
    INCOME: "DIVIDEND",
    DRIP: "DRIP",
    REINVEST: "DRIP",
    REINVESTED: "DRIP",
    REINVESTED_DISTRIBUTION: "DRIP",
    DEPOSIT: "DEPOSIT",
    CONTRIBUTION: "DEPOSIT",
    CASH_IN: "DEPOSIT",
    WITHDRAW: "WITHDRAW",
    WITHDRAWAL: "WITHDRAW",
    CASH_OUT: "WITHDRAW"
};

const SAMPLE_TEMPLATE_ROWS = [
    ["2025-01-15", "DEPOSIT", "", "", "", "0.00", "0.00", "50000.00", "Initial investment deposit"],
    ["2025-01-16", "BUY", "STX40", "250", "76.50", "47.81", "68.12", "19125.00", "Core SA Top 40 purchase"],
    ["2025-01-16", "BUY", "STXWDM", "200", "91.20", "45.60", "64.95", "18240.00", "Global MSCI World sleeve"],
    ["2025-04-15", "DIVIDEND", "STX40", "", "", "0.00", "35.40", "177.00", "Q1 distribution (net of 20% DWT in other costs)"],
    ["2025-06-20", "DRIP", "STXWDM", "1.45", "95.00", "0.00", "0.00", "137.75", "Reinvested semi-annual distribution"],
    ["2025-09-10", "SELL", "STX40", "50", "82.40", "18.50", "14.20", "4120.00", "Partial rebalance trim"],
    ["2025-10-01", "WITHDRAW", "", "", "", "0.00", "0.00", "2500.00", "Cash withdrawal"]
];

/**
 * Generates an RFC 4180 CSV template string ready for download.
 */
export function generateCsvImportTemplate() {
    const esc = (val) => {
        const s = String(val ?? "");
        return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
        IMPORT_TEMPLATE_HEADERS.map(esc).join(","),
        ...SAMPLE_TEMPLATE_ROWS.map(r => r.map(esc).join(","))
    ];
    return lines.join("\r\n");
}

/**
 * Generates an Excel-native SpreadsheetML (.xls) template that opens cleanly in Microsoft Excel,
 * LibreOffice Calc, and Google Sheets, and can be re-uploaded directly.
 */
export function generateExcelImportTemplate() {
    const xmlEsc = (s) => String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    const makeRow = (cells, isHeader = false) => {
        const styleAttr = isHeader ? ' ss:StyleID="hdr"' : "";
        return `<Row>${cells.map((c, idx) => {
            const isNum = !isHeader && idx >= 3 && idx <= 7 && c !== "" && !isNaN(Number(c));
            const type = isNum ? "Number" : "String";
            return `<Cell${styleAttr}><Data ss:Type="${type}">${xmlEsc(c)}</Data></Cell>`;
        }).join("")}</Row>`;
    };

    const rowsXml = [
        makeRow(IMPORT_TEMPLATE_HEADERS, true),
        ...SAMPLE_TEMPLATE_ROWS.map(r => makeRow(r, false))
    ].join("\n      ");

    return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="hdr">
   <Font ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#1E293B" ss:Pattern="Solid"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="JSE_Transactions">
  <Table>
      ${rowsXml}
  </Table>
 </Worksheet>
</Workbook>`;
}

/**
 * Parses CSV or TSV text into a 2D array of strings (handles quoted fields, escaped quotes, BOM, ; or , delimiter).
 */
export function parseCsvText(text) {
    if (!text || typeof text !== "string") return [];
    const clean = text.replace(/^\uFEFF/, "").trim();
    if (!clean) return [];

    // Auto-detect delimiter from header line
    const firstLine = clean.split(/\r?\n/)[0] || "";
    const semiCount = (firstLine.match(/;/g) || []).length;
    const commaCount = (firstLine.match(/,/g) || []).length;
    const tabCount = (firstLine.match(/\t/g) || []).length;
    const delim = tabCount > Math.max(commaCount, semiCount) ? "\t" : (semiCount > commaCount ? ";" : ",");

    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
        const ch = clean[i];
        const next = clean[i + 1];
        if (inQuotes) {
            if (ch === '"' && next === '"') {
                field += '"';
                i++;
            } else if (ch === '"') {
                inQuotes = false;
            } else {
                field += ch;
            }
        } else {
            if (ch === '"') {
                inQuotes = true;
            } else if (ch === delim) {
                row.push(field.trim());
                field = "";
            } else if (ch === "\r" && next === "\n") {
                row.push(field.trim());
                if (row.some(c => c !== "")) rows.push(row);
                row = [];
                field = "";
                i++;
            } else if (ch === "\n" || ch === "\r") {
                row.push(field.trim());
                if (row.some(c => c !== "")) rows.push(row);
                row = [];
                field = "";
            } else {
                field += ch;
            }
        }
    }
    row.push(field.trim());
    if (row.some(c => c !== "")) rows.push(row);
    return rows;
}

/**
 * Parses Excel SpreadsheetML XML (.xls / .xml) into a 2D array of strings.
 */
export function parseSpreadsheetMlXml(xmlText) {
    const rows = [];
    const rowMatches = xmlText.match(/<Row\b[^>]*>[\s\S]*?<\/Row>/gi) || [];
    for (const rXml of rowMatches) {
        const cells = [];
        const cellMatches = rXml.match(/<Cell\b[^>]*>[\s\S]*?<\/Cell>/gi) || [];
        let colCursor = 1;
        for (const cXml of cellMatches) {
            const idxMatch = cXml.match(/ss:Index="(\d+)"/i);
            if (idxMatch) {
                const targetIdx = parseInt(idxMatch[1], 10);
                while (colCursor < targetIdx) { cells.push(""); colCursor++; }
            }
            const dataMatch = cXml.match(/<Data\b[^>]*>([\s\S]*?)<\/Data>/i);
            const raw = dataMatch ? dataMatch[1] : "";
            const decoded = raw
                .replace(/&amp;/g, "&")
                .replace(/&lt;/g, "<")
                .replace(/&gt;/g, ">")
                .replace(/&quot;/g, '"')
                .replace(/&#39;/g, "'")
                .trim();
            cells.push(decoded);
            colCursor++;
        }
        if (cells.some(c => c !== "")) rows.push(cells);
    }
    return rows;
}

/**
 * Native ZIP deflate-raw decompressor supporting both Browser (DecompressionStream) and Node (zlib).
 */
async function inflateRawBytes(compressedBytes) {
    if (typeof DecompressionStream !== "undefined") {
        const ds = new DecompressionStream("deflate-raw");
        const writer = ds.writable.getWriter();
        writer.write(compressedBytes);
        writer.close();
        const ab = await new Response(ds.readable).arrayBuffer();
        return new Uint8Array(ab);
    }
    // Node.js fallback
    const zlib = await import("zlib");
    return new Uint8Array(zlib.inflateRawSync(Buffer.from(compressedBytes)));
}

/**
 * Lightweight zero-dependency OOXML .xlsx workbook reader (reads first worksheet + sharedStrings).
 */
export async function parseXlsxArrayBuffer(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const decoder = new TextDecoder("utf-8");

    // Locate End of Central Directory (EOCD) signature 0x06054b50
    let eocdOffset = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
        if (dv.getUint32(i, true) === 0x06054b50) {
            eocdOffset = i;
            break;
        }
    }
    if (eocdOffset < 0) throw new Error("Invalid .xlsx file (ZIP directory not found).");

    const cdOffset = dv.getUint32(eocdOffset + 16, true);
    const cdEntries = dv.getUint16(eocdOffset + 10, true);
    const files = new Map();

    let ptr = cdOffset;
    for (let e = 0; e < cdEntries; e++) {
        if (dv.getUint32(ptr, true) !== 0x02014b50) break;
        const compression = dv.getUint16(ptr + 10, true);
        const compSize = dv.getUint32(ptr + 20, true);
        const nameLen = dv.getUint16(ptr + 28, true);
        const extraLen = dv.getUint16(ptr + 30, true);
        const commentLen = dv.getUint16(ptr + 32, true);
        const localHeaderOffset = dv.getUint32(ptr + 42, true);
        const fileName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
        ptr += 46 + nameLen + extraLen + commentLen;

        if (fileName === "xl/sharedStrings.xml" || /^xl\/worksheets\/sheet1\.xml$/i.test(fileName)) {
            const lhNameLen = dv.getUint16(localHeaderOffset + 26, true);
            const lhExtraLen = dv.getUint16(localHeaderOffset + 28, true);
            const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
            const slice = bytes.subarray(dataStart, dataStart + compSize);
            let contentBytes;
            if (compression === 0) contentBytes = slice;
            else if (compression === 8) contentBytes = await inflateRawBytes(slice);
            else continue;
            files.set(fileName, decoder.decode(contentBytes));
        }
    }

    const sheetXml = files.get("xl/worksheets/sheet1.xml");
    if (!sheetXml) throw new Error("Could not locate worksheet1 inside .xlsx workbook.");

    // Parse shared strings
    const sharedStrings = [];
    const ssXml = files.get("xl/sharedStrings.xml") || "";
    const siMatches = ssXml.match(/<si\b[^>]*>[\s\S]*?<\/si>/gi) || [];
    for (const si of siMatches) {
        const tParts = [...si.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi)].map(m => m[1]);
        sharedStrings.push(
            tParts.join("")
                .replace(/&amp;/g, "&")
                .replace(/&lt;/g, "<")
                .replace(/&gt;/g, ">")
                .replace(/&quot;/g, '"')
                .replace(/&#39;/g, "'")
        );
    }

    const colLettersToIndex = (letters) => {
        let idx = 0;
        for (let i = 0; i < letters.length; i++) {
            idx = idx * 26 + (letters.charCodeAt(i) - 64);
        }
        return idx - 1;
    };

    const rows = [];
    const rowMatches = sheetXml.match(/<row\b[^>]*>[\s\S]*?<\/row>/gi) || [];
    for (const rXml of rowMatches) {
        const rowArr = [];
        const cellMatches = rXml.match(/<c\b[^>]*>[\s\S]*?<\/c>/gi) || [];
        for (const cXml of cellMatches) {
            const refMatch = cXml.match(/\br="([A-Z]+)\d+"/i);
            const colIdx = refMatch ? colLettersToIndex(refMatch[1].toUpperCase()) : rowArr.length;
            while (rowArr.length < colIdx) rowArr.push("");

            const typeMatch = cXml.match(/\bt="([^"]+)"/i);
            const cType = typeMatch ? typeMatch[1] : "";
            const vMatch = cXml.match(/<v>([\s\S]*?)<\/v>/i);
            const inlineMatch = cXml.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>[\s\S]*?<\/is>/i);
            let val = "";
            if (cType === "s" && vMatch) {
                val = sharedStrings[parseInt(vMatch[1], 10)] ?? "";
            } else if (cType === "inlineStr" && inlineMatch) {
                val = inlineMatch[1];
            } else if (vMatch) {
                val = vMatch[1];
            }
            rowArr[colIdx] = String(val).trim();
        }
        if (rowArr.some(c => c !== "")) rows.push(rowArr);
    }
    return rows;
}

/**
 * Parses flexible date formats: YYYY-MM-DD, DD/MM/YYYY, YYYY/MM/DD, or Excel serial numbers.
 */
function parseFlexibleDate(raw) {
    const s = String(raw ?? "").trim();
    if (!s) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    // YYYY/MM/DD
    let m = s.match(/^(\d{4})[\/.](\d{1,2})[\/.](\d{1,2})$/);
    if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    // DD/MM/YYYY or DD-MM-YYYY (South African standard)
    m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
    if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    // Excel serial date (e.g., 45672 -> 2025-01-15)
    if (/^\d{5}(\.\d+)?$/.test(s)) {
        const serial = parseFloat(s);
        if (serial > 20000 && serial < 70000) {
            const utcMs = Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000;
            return new Date(utcMs).toISOString().slice(0, 10);
        }
    }
    const dt = new Date(s);
    if (!isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
    return null;
}

function cleanNum(raw) {
    if (raw === undefined || raw === null || raw === "") return 0;
    const cleaned = String(raw).replace(/[R$\s,]/g, "").trim();
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : NaN;
}

/**
 * Converts a 2D table (header + rows) into structured transaction objects and runs full validation.
 */
export function validateImportedTable(table2D, { existingTransactions = [], existingCashLedger = [], etfUniverse = null } = {}) {
    if (!Array.isArray(table2D) || table2D.length < 2) {
        return {
            rows: [],
            summary: { total: 0, valid: 0, warnings: 0, errors: 1, duplicates: 0 },
            fatalError: "File must contain a header row and at least one transaction row."
        };
    }

    const headers = table2D[0].map(h => String(h || "").toLowerCase().replace(/[^a-z0-9]/g, ""));
    const findCol = (aliases) => headers.findIndex(h => aliases.some(a => h === a || h.includes(a)));

    const idxDate = findCol(["date", "tradedate", "entrydate", "settlementdate"]);
    const idxType = findCol(["type", "action", "transactiontype", "operation", "side"]);
    const idxTicker = findCol(["ticker", "symbol", "code", "etf", "instrument"]);
    const idxQty = findCol(["quantity", "qty", "shares", "units"]);
    const idxPrice = findCol(["price", "pricezar", "unitprice", "shareprice"]);
    const idxFees = findCol(["brokerage", "fees", "fee", "commission"]);
    const idxOther = findCol(["othercosts", "other", "stt", "strate", "tax", "costs"]);
    const idxAmount = findCol(["amount", "total", "value", "amountzar"]);
    const idxNotes = findCol(["notes", "description", "memo", "reference"]);

    const knownTickers = new Set(
        (etfUniverse && etfUniverse.length > 0 ? etfUniverse : getAllCanonicalEtfs())
            .map(e => String(e.ticker || "").toUpperCase())
    );

    // Build duplicate fingerprint set from existing ledger
    const existingKeys = new Set();
    (existingTransactions || []).forEach(t => {
        const k = `${String(t.trade_date || t.date || "").slice(0, 10)}|${String(t.type || t.transaction_type || "").toUpperCase()}|${String(t.ticker || "").toUpperCase()}|${Number(t.quantity || 0).toFixed(2)}`;
        existingKeys.add(k);
    });
    (existingCashLedger || []).forEach(c => {
        const k = `${String(c.entry_date || c.date || "").slice(0, 10)}|${String(c.type || c.entry_type || "").toUpperCase()}||${Number(c.amount || 0).toFixed(2)}`;
        existingKeys.add(k);
    });

    const rows = [];
    let valid = 0, warnings = 0, errors = 0, duplicates = 0;

    for (let r = 1; r < table2D.length; r++) {
        const raw = table2D[r];
        if (!raw || raw.every(c => !String(c || "").trim())) continue;

        const rowErrors = [];
        const rowWarnings = [];

        const rawDate = idxDate >= 0 ? raw[idxDate] : raw[0];
        const isoDate = parseFlexibleDate(rawDate);
        if (!isoDate) rowErrors.push(`Invalid date "${rawDate || ""}"`);

        const rawType = String(idxType >= 0 ? raw[idxType] : raw[1] || "").toUpperCase().trim();
        const type = TYPE_ALIASES[rawType] || rawType;
        if (!VALID_TX_TYPES.has(type)) {
            rowErrors.push(`Unsupported type "${rawType || ""}" (use BUY, SELL, DIVIDEND, DRIP, DEPOSIT, WITHDRAW)`);
        }

        const ticker = String(idxTicker >= 0 ? raw[idxTicker] : raw[2] || "").toUpperCase().trim();
        const isSecurityTx = type === "BUY" || type === "SELL" || type === "DRIP";
        if (isSecurityTx && !ticker) {
            rowErrors.push(`Ticker is required for ${type}`);
        } else if (ticker && knownTickers.size > 0 && !knownTickers.has(ticker)) {
            rowWarnings.push(`Ticker "${ticker}" not in canonical JSE ETF registry (will import as custom)`);
        }

        const quantity = cleanNum(idxQty >= 0 ? raw[idxQty] : raw[3]);
        const price = cleanNum(idxPrice >= 0 ? raw[idxPrice] : raw[4]);
        const brokerageFees = cleanNum(idxFees >= 0 ? raw[idxFees] : raw[5]);
        const otherCosts = cleanNum(idxOther >= 0 ? raw[idxOther] : raw[6]);
        let amount = cleanNum(idxAmount >= 0 ? raw[idxAmount] : raw[7]);
        const notes = String(idxNotes >= 0 ? raw[idxNotes] : raw[8] || "").trim();

        if (isNaN(quantity) || quantity < 0) rowErrors.push("Quantity must be a valid non-negative number");
        if (isNaN(price) || price < 0) rowErrors.push("Price must be a valid non-negative number");
        if (isNaN(brokerageFees) || brokerageFees < 0) rowErrors.push("Brokerage fees must be >= 0");
        if (isNaN(otherCosts) || otherCosts < 0) rowErrors.push("Other costs must be >= 0");
        if (isNaN(amount) || amount < 0) rowErrors.push("Amount must be >= 0");

        if ((type === "BUY" || type === "SELL") && (quantity <= 0 || price <= 0)) {
            rowErrors.push(`${type} requires Quantity > 0 and Price > 0`);
        }
        if ((type === "DEPOSIT" || type === "WITHDRAW" || type === "DIVIDEND") && amount <= 0 && (quantity * price) <= 0) {
            rowErrors.push(`${type} requires Amount_ZAR > 0`);
        }
        if (type === "DRIP" && amount <= 0 && (quantity * price) <= 0) {
            rowErrors.push("DRIP requires either Quantity & Price or Amount_ZAR > 0");
        }

        if (amount <= 0 && quantity > 0 && price > 0) {
            amount = Math.round(quantity * price * 100) / 100;
        }

        // Duplicate check
        const dupKey = (type === "DEPOSIT" || type === "WITHDRAW")
            ? `${isoDate || ""}|${type}||${Number(amount || 0).toFixed(2)}`
            : `${isoDate || ""}|${type}|${ticker}|${Number(quantity || 0).toFixed(2)}`;
        const isDuplicate = existingKeys.has(dupKey);
        if (isDuplicate) {
            rowWarnings.push("Potential duplicate of an existing ledger record");
            duplicates++;
        }

        const status = rowErrors.length > 0 ? "error" : (rowWarnings.length > 0 ? "warning" : "valid");
        if (status === "error") errors++;
        else if (status === "warning") warnings++;
        else valid++;

        rows.push({
            rowNumber: r + 1,
            selected: status !== "error" && !isDuplicate,
            status,
            isDuplicate,
            errors: rowErrors,
            warnings: rowWarnings,
            record: {
                date: isoDate,
                type,
                ticker,
                quantity: Number.isFinite(quantity) ? quantity : 0,
                price: Number.isFinite(price) ? price : 0,
                brokerage_fees: Number.isFinite(brokerageFees) ? brokerageFees : 0,
                other_costs: Number.isFinite(otherCosts) ? otherCosts : 0,
                amount: Number.isFinite(amount) ? amount : 0,
                notes
            }
        });
    }

    return {
        rows,
        summary: {
            total: rows.length,
            valid,
            warnings,
            errors,
            duplicates
        },
        fatalError: null
    };
}

/**
 * Auto-detects file format (.csv, .tsv, .xls/.xml SpreadsheetML, .xlsx OOXML) and returns validated rows.
 */
export async function parseAndValidateImportFile({ fileName = "import.csv", text = null, arrayBuffer = null, existingTransactions = [], existingCashLedger = [], etfUniverse = null }) {
    const lower = String(fileName || "").toLowerCase();
    let table2D = [];

    if (lower.endsWith(".xlsx") && arrayBuffer) {
        table2D = await parseXlsxArrayBuffer(arrayBuffer);
    } else if ((lower.endsWith(".xls") || lower.endsWith(".xml")) && (text || arrayBuffer)) {
        const str = text || new TextDecoder("utf-8").decode(new Uint8Array(arrayBuffer));
        if (str.includes("<Workbook") || str.includes("<Row")) {
            table2D = parseSpreadsheetMlXml(str);
        } else {
            table2D = parseCsvText(str);
        }
    } else {
        const str = text || (arrayBuffer ? new TextDecoder("utf-8").decode(new Uint8Array(arrayBuffer)) : "");
        table2D = parseCsvText(str);
    }

    return validateImportedTable(table2D, { existingTransactions, existingCashLedger, etfUniverse });
}
