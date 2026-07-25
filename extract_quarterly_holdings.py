import os
import re
import json
from curl_cffi import requests
from bs4 import BeautifulSoup
from pypdf import PdfReader

# List of target JSE tickers in our local app catalog
DB_TICKERS = [
    "STX40", "FNBT40", "ETFT40", "STXCAP", "STXRES", "STXINDY", "STXIND", "STXFIN", "STXDIV", "STXRAF",
    "STXQUA", "STXMMT", "STXVEQ", "STXSHA", "STXID", "STXWDM", "STX500", "SYG500", "FNB500", "STXNDA",
    "STXEME", "STXEMG", "FNBEMG", "SYGCN", "STXCHN", "STXEUR", "SYGEU", "STXJPN", "SYGJP", "SYGUS",
    "SYGWD", "FNBWDM", "STXACW", "STXESG", "SYGESG", "STXWIS", "STGVI", "STXILB", "FNBINF", "STXTRA",
    "ETFILS", "NFILB", "STANBND", "ETFUSD", "FNBWGB", "STXPRO", "SYGP", "STANREIT", "GLD", "PLT"
]

# Helper manual mappings for tickers that are named differently or AMETFs
TICKER_OVERRIDES = {
    "STGVI": "STXGVI",    # Satrix GOVI ETF
    "PLT": "ETFPLT",      # 1nvest Platinum ETF
    "GLD": "GLD",         # ABSA NewGold
}

# Fallbacks for AMETFs or files not in the main ETP table
MANUAL_PDFS = {
    "SYG4IR": "https://www.sygnia.co.za/wp-content/uploads/2026/05/Sygnia-Itrix-4th-Industrial-Revolution-Global-Equity-ETF-MDD-mar2026.pdf"
}

def clean_name(name):
    # Remove common corporate suffixes and clean up spaces
    name = re.sub(r'\s+(?:Ltd|Plc|Group|Corp|Co|Incorporated|Inc|Holding|Holdings|Limited|Ord Shs|Ord|Shs)\b', '', name, flags=re.IGNORECASE)
    name = re.sub(r'\b(?:Class A|Class C|Ordinary Shares)\b', '', name, flags=re.IGNORECASE)
    return name.strip()

def parse_date(text):
    # Search for quarter date pattern in the text (e.g. 31 March 2026 or 31 MAR 2026)
    months = {
        "jan": "01", "feb": "02", "mar": "03", "apr": "04", "may": "05", "jun": "06",
        "jul": "07", "aug": "08", "sep": "09", "oct": "10", "nov": "11", "dec": "12",
        "january": "01", "february": "02", "march": "03", "april": "04", "june": "06",
        "july": "07", "august": "08", "september": "09", "october": "10", "november": "11", "december": "12"
    }
    
    # Try common formats like "31 March 2026" or "31 MAR 2026"
    match = re.search(r'(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})', text)
    if match:
        day, month_str, year = match.groups()
        month_str = month_str.lower()
        month = months.get(month_str, "03")
        return f"{year}-{month}-{int(day):02d}"
        
    # Check if MDD contains "31-Mar-26" or similar
    match = re.search(r'(\d{1,2})-([A-Za-z]{3})-(\d{2,4})', text)
    if match:
        day, month_str, year = match.groups()
        month_str = month_str.lower()[:3]
        month = months.get(month_str, "03")
        if len(year) == 2:
            year = "20" + year
        return f"{year}-{month}-{int(day):02d}"
        
    return "2026-03-31" # Default reporting quarter date fallback

def parse_holdings(text, ticker):
    # Special cases: Physical metals
    if ticker in ["GLD", "ETFGLD", "NGPLD", "PLT", "ETFPLT", "NGPLT", "ETFPLD"]:
        metal = "Gold Bullion" if "gold" in ticker.lower() or ticker == "GLD" else "Platinum Bullion"
        if "pld" in ticker.lower():
            metal = "Palladium Bullion"
        return [{"name": metal, "weight": 100.00}]

    lines = [line.strip() for line in text.split('\n') if line.strip()]
    holdings = []
    
    # Check for Satrix/1nvest "TOP HOLDINGS" format
    satrix_header_idx = -1
    for idx, line in enumerate(lines):
        if "TOP HOLDINGS" in line.upper() or "TOP 10 HOLDINGS" in line.upper():
            satrix_header_idx = idx
            break
            
    if satrix_header_idx != -1:
        # Satrix lines usually look like: "Capitec Bank Holdings Ltd 4.90" or "Naspers Ltd 8.84"
        # We look ahead up to 15 lines and try to extract name + float
        count = 0
        for i in range(satrix_header_idx + 1, min(len(lines), satrix_header_idx + 18)):
            line = lines[i]
            # Match: <Name> <number>
            m = re.match(r'^(.+?)\s+(\d+\.\d+)\s*%?$', line)
            if m:
                h_name, h_weight = m.groups()
                # Exclude lines that are part of footer/disclaimers
                if "valterra" in h_name.lower() or any(term in h_name.lower() for term in ["fais", "minimum", "collective", "disclosure"]):
                    continue
                holdings.append({
                    "name": clean_name(h_name),
                    "weight": float(h_weight)
                })
                count += 1
                if count >= 10:
                    break

    # If not populated, check for Sygnia/10X "Top 10 Holdings" format
    if len(holdings) < 10:
        sygnia_header_idx = -1
        for idx, line in enumerate(lines):
            if "TOP 10 HOLDINGS" in line.upper() or "TOP LOOK-THROUGH HOLDINGS" in line.upper():
                sygnia_header_idx = idx
                break
                
        if sygnia_header_idx != -1:
            count = 0
            for i in range(sygnia_header_idx + 1, min(len(lines), sygnia_header_idx + 18)):
                line = lines[i]
                # Filter out header labels like "Instrument Percent"
                if "instrument" in line.lower() or "percent" in line.lower() or "look-through" in line.lower():
                    continue
                m = re.match(r'^(.+?)\s+(\d+\.?\d*)\s*%?$', line)
                if m:
                    h_name, h_weight = m.groups()
                    holdings.append({
                        "name": clean_name(h_name),
                        "weight": float(h_weight)
                    })
                    count += 1
                    if count >= 10:
                        break
                        
    # Last fallback general parser (just scan lines for names and weights)
    if len(holdings) < 5:
        # Find lines with percentages at the end
        for line in lines:
            m = re.match(r'^([a-zA-Z\s\&\.\-\,\)\(\[\]\d]+?)\s+(\d+\.\d+)\s*%$', line)
            if m:
                h_name, h_weight = m.groups()
                # Exclude common headers/footers
                if len(h_name) > 3 and not any(term in h_name.lower() for term in ["volatility", "drawdown", "return", "ter", "fee", "payout"]):
                    holdings.append({
                        "name": clean_name(h_name),
                        "weight": float(h_weight)
                    })
                    if len(holdings) >= 10:
                        break

    return holdings[:10]

def scrape_and_parse():
    print("Running ETFSA factsheet links scraper...")
    url = "https://etfsa.co.za/information-centre/fund-library/etp/"
    
    try:
        res = requests.get(url, impersonate="chrome")
        if res.status_code != 200:
            print(f"Failed to fetch ETP list. Status: {res.status_code}")
            return
    except Exception as e:
        print("Scraper HTTP request error:", e)
        return
        
    soup = BeautifulSoup(res.text, "html.parser")
    rows = soup.find_all("tr")
    
    etfsa_mappings = {}
    for r in rows:
        cells = r.find_all("td")
        if len(cells) >= 8:
            ticker = cells[5].get_text(strip=True).upper()
            name = cells[1].get_text(strip=True)
            link_el = cells[7].find("a")
            pdf_url = link_el["href"] if link_el and "href" in link_el.attrs else ""
            if ticker and pdf_url:
                etfsa_mappings[ticker] = {
                    "name": name,
                    "pdf_url": pdf_url
                }
                
    print(f"Extracted {len(etfsa_mappings)} ETP entries from ETFSA.")
    
    # Generate final links mapping
    final_mappings = {}
    for t in DB_TICKERS:
        # Check manual overrides first
        override_key = TICKER_OVERRIDES.get(t)
        if override_key and override_key in etfsa_mappings:
            final_mappings[t] = etfsa_mappings[override_key]["pdf_url"]
        # Check manual PDFs
        elif t in MANUAL_PDFS:
            final_mappings[t] = MANUAL_PDFS[t]
        # Check direct match
        elif t in etfsa_mappings:
            final_mappings[t] = etfsa_mappings[t]["pdf_url"]
        # Check alternative naming
        else:
            alt_keys = [k for k in etfsa_mappings.keys() if t in k or k in t]
            if alt_keys:
                final_mappings[t] = etfsa_mappings[alt_keys[0]]["pdf_url"]
                
    print(f"Mapped {len(final_mappings)}/{len(DB_TICKERS)} tickers to factsheets.")
    
    # Now parse holdings for each matched ticker
    parsed_results = []
    temp_pdf = "temp_download.pdf"
    
    for idx, (ticker, pdf_url) in enumerate(final_mappings.items()):
        print(f"\n[{idx+1}/{len(final_mappings)}] Downloading and parsing PDF for {ticker}...")
        try:
            res = requests.get(pdf_url, impersonate="chrome")
            if res.status_code == 200:
                with open(temp_pdf, "wb") as f:
                    f.write(res.content)
                
                reader = PdfReader(temp_pdf)
                full_text = ""
                for page in reader.pages:
                    full_text += page.extract_text() + "\n"
                
                # Parse date and holdings
                quarter_date = parse_date(full_text)
                holdings = parse_holdings(full_text, ticker)
                
                if holdings:
                    print(f"   Extracted {len(holdings)} holdings for {quarter_date}")
                    parsed_results.append({
                        "ticker": ticker,
                        "factsheet_url": pdf_url,
                        "quarter_date": quarter_date,
                        "holdings": holdings
                    })
                else:
                    print(f"   Could not parse holdings table for {ticker}. Check text output.")
                    parsed_results.append({
                        "ticker": ticker,
                        "factsheet_url": pdf_url,
                        "quarter_date": quarter_date,
                        "holdings": []
                    })
            else:
                print(f"   Failed to download PDF (Status: {res.status_code})")
        except Exception as e:
            print(f"   Error processing factsheet PDF for {ticker}: {e}")
            
        if os.path.exists(temp_pdf):
            os.remove(temp_pdf)
            
    # Output result as JSON
    output_path = "C:\\Users\\DKZ\\.gemini\\antigravity-ide\\brain\\6ef00721-1931-4c2b-a6c2-c060ee904378\\quarterly_extracted_data.json"
    with open(output_path, "w") as f:
        json.dump(parsed_results, f, indent=2)
    print(f"\nFinished. Saved {len(parsed_results)} parsed results to {output_path}")

if __name__ == "__main__":
    scrape_and_parse()
