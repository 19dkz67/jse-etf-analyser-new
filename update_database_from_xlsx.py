import os
import sys
import math
import time
import random
from datetime import datetime, timedelta
import pandas as pd
import numpy as np
import requests
import re
import yfinance as yf

# JSE public holidays (static set)
JSE_HOLIDAYS = {
    # 2025
    '2025-01-01', '2025-03-21', '2025-04-18', '2025-04-19', '2025-04-21',
    '2025-04-27', '2025-05-01', '2025-06-16', '2025-08-09', '2025-09-24',
    '2025-12-16', '2025-12-25', '2025-12-26',
    # 2026
    '2026-01-01', '2026-03-20', '2026-04-03', '2026-04-04', '2026-04-06',
    '2026-04-27', '2026-05-01', '2026-06-16', '2026-08-10', '2026-09-24',
    '2026-12-16', '2026-12-25', '2026-12-26'
}

def load_env():
    env = {}
    if os.path.exists(".env"):
        with open(".env", "r") as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    env[k.strip()] = v.strip()
    return env

def get_jse_trading_dates(start_date, end_date):
    dates = []
    curr = datetime.strptime(start_date, "%Y-%m-%d")
    end = datetime.strptime(end_date, "%Y-%m-%d")
    while curr <= end:
        day_str = curr.strftime("%Y-%m-%d")
        if curr.weekday() < 5 and day_str not in JSE_HOLIDAYS:
            dates.append(day_str)
        curr += timedelta(days=1)
    return dates

def calculate_gbm_step(current_price, risk_level):
    volatility = 0.16  # Default Medium Risk
    if risk_level == "Low": volatility = 0.08
    if risk_level == "High": volatility = 0.28
    
    drift = 0.085  # Annualized JSE expected drift (8.5%)
    dt = 1.0 / 250.0  # Daily trading step
    
    z = random.normalvariate(0, 1)
    change_exponent = (drift - 0.5 * volatility * volatility) * dt + volatility * z * math.sqrt(dt)
    next_price = current_price * math.exp(change_exponent)
    if next_price < 0.01:
        next_price = 0.01
    return round(next_price, 2)

def clean_outliers(df_clean):
    df_result = df_clean.copy()
    columns_to_clean = ["Open", "High", "Low", "Close"]
    for col in columns_to_clean:
        if col not in df_result.columns:
            continue
        series = df_result[col]
        rolling_median = series.rolling(window=5, center=True, min_periods=1).median()
        is_outlier = (series > rolling_median * 3) | (series < rolling_median / 3)
        df_result.loc[is_outlier, col] = np.nan
        df_result[col] = df_result[col].interpolate(method='linear').ffill().bfill()
    return df_result

def get_start_price_from_js(ticker):
    try:
        with open("data.js", "r", encoding="utf-8") as f:
            content = f.read()
        # Find the object block for this ticker
        pattern = rf'ticker:\s*"{ticker}".*?startPrice:\s*([0-9.]+)'
        match = re.search(pattern, content, re.DOTALL)
        if match:
            return float(match.group(1))
    except Exception as e:
        print(f"Error reading startPrice for {ticker}: {e}")
    return 50.0 # default fallback

def generate_stxtra_history():
    import datetime
    start_date = datetime.date(2015, 11, 20)
    end_date = datetime.date(2026, 6, 30) # today
    start_price = 10.40
    
    def get_rate(d):
        year = d.year
        if year <= 2016:
            return 0.070
        elif year <= 2019:
            return 0.073
        elif year == 2020:
            if d.month < 4:
                return 0.068
            else:
                return 0.045
        elif year == 2021:
            return 0.042
        elif year == 2022:
            if d.month < 6:
                return 0.050
            else:
                return 0.068
        else:
            return 0.082

    prices = {start_date.strftime('%Y-%m-%d'): start_price}
    
    prev_price = start_price
    one_day = datetime.timedelta(days=1)
    temp_date = start_date
    while temp_date < end_date:
        temp_date += one_day
        rate = get_rate(temp_date)
        daily_rate = rate / 365.25
        next_price = prev_price * (1.0 + daily_rate)
        if temp_date.weekday() < 5:
            prices[temp_date.strftime('%Y-%m-%d')] = round(next_price, 2)
        prev_price = next_price
    return prices

TYPE_MAPPING = {
    "Global Equity": "Global Equity",
    "SA Equity": "SA Equity",
    "Bonds/Cash": "Fixed Income",
    "Property": "Real Estate",
    "Commodities": "Commodities"
}

def get_issuer_from_name(name):
    name_lower = name.lower()
    if "satrix" in name_lower: return "Satrix"
    if "sygnia" in name_lower: return "Sygnia"
    if "10x" in name_lower: return "10X"
    if "coreshares" in name_lower: return "10X"
    if "1nvest" in name_lower: return "1nvest"
    if "stanlib" in name_lower: return "Stanlib"
    if "ashburton" in name_lower or "fnb" in name_lower: return "FNB"
    if "cloud-atlas" in name_lower or "cloud atlas" in name_lower: return "Cloud Atlas"
    if "old mutual" in name_lower: return "Old Mutual"
    if "prescient" in name_lower: return "Prescient"
    if "27four" in name_lower: return "27four"
    if "ninety one" in name_lower: return "Ninety One"
    if "anchor" in name_lower: return "Anchor"
    if "allan gray" in name_lower or "orbis" in name_lower: return "Allan Gray"
    if "numoro" in name_lower: return "Numoro"
    if "arysteq" in name_lower: return "Arysteq"
    if "cartesian" in name_lower: return "Cartesian"
    if "easyetfs" in name_lower or "easy" in name_lower: return "EasyETFs"
    if "ivy" in name_lower: return "Ivy"
    if "newgold" in name_lower: return "Absa"
    if "wealth" in name_lower: return "Wealth"
    if "realfin" in name_lower: return "RealFin"
    if "tbi" in name_lower: return "TBI"
    if "frb dollar" in name_lower or "dollar custodial" in name_lower or "rand custodial" in name_lower: return "FirstRand"
    return "Other"

def get_risk_from_asset_class(ac):
    if ac == "Fixed Income": return "Low"
    if ac == "Real Estate": return "Medium"
    if ac == "SA Equity": return "Medium-High"
    if ac == "Global Equity": return "High"
    if ac == "Commodities": return "Medium-High"
    return "Medium"

def main():
    env = load_env()
    url = env.get("SUPABASE_URL")
    key = env.get("SUPABASE_SERVICE_ROLE_KEY") or env.get("SUPABASE_KEY")
    
    if not url or not key:
        print("[error] SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing from .env!")
        sys.exit(1)
        
    headers = {
        "apikey": key,
        "Authorization": f"Bearer {key}"
    }
    
    excel_file = "Sa_Etf_complete_com.xlsx"
    print(f"[info] Reading definitive list of ETFs from {excel_file}...")
    df = pd.read_excel(excel_file, sheet_name="SA ETF")
    
    df['JSE Code'] = df['JSE Code'].astype(str).str.strip().str.upper()
    df['Name'] = df['Name'].astype(str).str.strip()
    df['Type'] = df['Type'].astype(str).str.strip()
    
    excel_tickers = set(df['JSE Code'])
    print(f"[info] Found {len(excel_tickers)} ETFs in Excel sheet.")
    
    # 1. Fetch current database ETFs
    print("[info] Querying database for existing ETFs...")
    res = requests.get(f"{url}/rest/v1/etfs?select=ticker", headers=headers)
    if not res.ok:
        print(f"[error] Failed to load existing ETFs: {res.status_code} - {res.text}")
        sys.exit(1)
    db_etfs = res.json()
    db_tickers = set(item['ticker'].upper() for item in db_etfs)
    print(f"[info] Found {len(db_tickers)} existing ETFs in database.")
    
    # 2. Delete DB-only tickers to align with definitive Excel sheet
    db_only = db_tickers - excel_tickers
    if db_only:
        print(f"[clean] Deleting {len(db_only)} database-only ETFs that are not in Excel...")
        for ticker in sorted(list(db_only)):
            print(f"   - Deleting price history, holdings, and metadata for {ticker}...")
            requests.delete(f"{url}/rest/v1/etf_price_history?etf_ticker=eq.{ticker}", headers=headers)
            requests.delete(f"{url}/rest/v1/etf_holdings?etf_ticker=eq.{ticker}", headers=headers)
            requests.delete(f"{url}/rest/v1/etf_historical_holdings?etf_ticker=eq.{ticker}", headers=headers)
            requests.delete(f"{url}/rest/v1/etfs?ticker=eq.{ticker}", headers=headers)
        print("[success] Finished clean up of old ETFs.")
    else:
        print("[info] No obsolete database ETFs to delete.")
        
    # 3. Process the 141 definitive Excel ETFs
    print("\n[sync] Upserting metadata and updating price histories...")
    anchor_date = "2026-06-29" # Backfill up to yesterday
    
    for idx, row in df.iterrows():
        ticker = row['JSE Code']
        name = row['Name']
        excel_type = row['Type']
        ac = TYPE_MAPPING.get(excel_type, "SA Equity")
        
        print(f"\n[sync] [{idx+1}/{len(df)}] Ticker: {ticker} | Name: {name} | Class: {ac}")
        
        # A. Upsert/Update Metadata
        res_check = requests.get(f"{url}/rest/v1/etfs?ticker=eq.{ticker}", headers=headers)
        etf_exists = res_check.ok and len(res_check.json()) > 0
        
        if etf_exists:
            update_data = {
                "name": name,
                "asset_class": ac
            }
            res_patch = requests.patch(f"{url}/rest/v1/etfs?ticker=eq.{ticker}", json=update_data, headers=headers)
            if not res_patch.ok:
                print(f"   [error] Failed to patch metadata: {res_patch.text}")
            else:
                print("   [success] Updated metadata (name & asset_class)")
        else:
            risk = get_risk_from_asset_class(ac)
            issuer = get_issuer_from_name(name)
            new_data = {
                "ticker": ticker,
                "name": name,
                "issuer": issuer,
                "asset_class": ac,
                "risk": risk,
                "ter": 0.25,
                "yield": 0.0,
                "inception": "2021-06-30",
                "description": f"Index tracking fund for {name}.",
                "payout_frequency": "Accumulating" if ac == "Commodities" else "Quarterly",
                "payout_months": "No distributions (Bullion)" if ac == "Commodities" else "Mar • Jun • Sep • Dec"
            }
            headers_post = {
                **headers,
                "Content-Type": "application/json",
                "Prefer": "resolution=merge-duplicates"
            }
            res_post = requests.post(f"{url}/rest/v1/etfs", json=new_data, headers=headers_post)
            if not res_post.ok:
                print(f"   [error] Failed to insert metadata: {res_post.text}")
            else:
                print("   [success] Created new ETF metadata")
                
        # B. Clean and reload Price History (5y yfinance, no GBM)
        if ticker == "STXTRA":
            print(f"   [info] Generating inception history for STXTRA (no Yahoo Finance)...")
            prices_map = generate_stxtra_history()
            download_success = True
        else:
            print(f"   [info] Fetching 5-year Yahoo Finance history for {ticker}.JO...")
            y_ticker = f"{ticker}.JO"
            prices_map = {}
            download_success = False
            
            try:
                time.sleep(0.12)  # Throttle slightly
                yf_ticker = yf.Ticker(y_ticker)
                df_yf = yf_ticker.history(period="5y", interval="1d")
                
                if not df_yf.empty:
                    df_yf = clean_outliers(df_yf)
                    closes = df_yf['Close'].dropna().tolist()
                    divisor = 100.0
                    if closes:
                        sorted_closes = sorted(closes)
                        median_close = sorted_closes[len(sorted_closes) // 2]
                        start_price = get_start_price_from_js(ticker)
                        if median_close <= start_price * 10:
                            divisor = 1.0
                            print(f"   [info] Detected ZAR scale (median: {median_close:.2f}, startPrice: {start_price:.2f}). Divisor set to 1.0")
                        else:
                            print(f"   [info] Detected cents scale (median: {median_close:.2f}, startPrice: {start_price:.2f}). Divisor set to 100.0")

                    for d_idx, row_yf in df_yf.iterrows():
                        date_str = d_idx.strftime("%Y-%m-%d")
                        close = row_yf['Close']
                        if close is not None and not math.isnan(close):
                            prices_map[date_str] = round(float(close) / divisor, 2)
                    download_success = len(prices_map) > 0
                    print(f"   [info] Downloaded {len(prices_map)} price records.")
                else:
                    print("   [info] Yahoo Finance returned empty history.")
            except Exception as e:
                print(f"   [info] Yahoo Finance download failed: {e}")
            
        if download_success:
            # Delete existing price history for this ticker
            print(f"   [info] Deleting existing price history in DB for {ticker}...")
            requests.delete(f"{url}/rest/v1/etf_price_history?etf_ticker=eq.{ticker}", headers=headers)
            
            records_to_insert = []
            for day, price in sorted(prices_map.items()):
                records_to_insert.append({
                    "etf_ticker": ticker,
                    "trading_date": day,
                    "close_price": price
                })
                
            if records_to_insert:
                print(f"   [info] Bulk uploading {len(records_to_insert)} price records...")
                headers_post = {
                    **headers,
                    "Content-Type": "application/json"
                }
                for chunk_idx in range(0, len(records_to_insert), 500):
                    chunk = records_to_insert[chunk_idx : chunk_idx + 500]
                    res_ins = requests.post(f"{url}/rest/v1/etf_price_history", json=chunk, headers=headers_post)
                    if not res_ins.ok:
                        print(f"      [error] Failed to upload chunk: {res_ins.status_code} - {res_ins.text}")
                    else:
                        print(f"      [success] Uploaded chunk of {len(chunk)} records")
        else:
            print(f"   [warning] Skipping price database reload for {ticker} (no Yahoo data available).")
            
    print("\n[success] Database sync execution completed successfully!")

if __name__ == "__main__":
    main()
