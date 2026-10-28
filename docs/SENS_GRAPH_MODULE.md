# JSE Category & SENS Intelligence Graph Module
## Architecture, Graph Schema, Neo4j Driver Integration & API Specification

**Module Name:** SENS Intelligence  
**Runtime:** Python 3.14 + FastAPI + official `neo4j` Python Driver (v6.4.1)  
**Host Application:** JSE ETF Analyzer (Node.js port 8080 reverse proxy + FastAPI port 8000)  
**Target Environment:** Local Workstations + Production (`https://jse-etf-analyzer.vercel.app/`)  
**Database Support:** Neo4j Aura (AuraDB Free / Pro) + Local Neo4j + Dual-Mode Integrated Engine  

---

## 1. Executive Summary & Objective

The **SENS Intelligence Module** connects the Johannesburg Stock Exchange (JSE) financial ecosystem into an institutional-grade financial knowledge graph. It enables wealth managers, equity analysts, and ETF investors to:
1. Navigate hierarchically from **JSE market categories** to constituent **listed companies** and active **securities**.
2. Ingest, deduplicate (SHA-256), and classify **SENS announcements** into a 16-class controlled event taxonomy with confidence scoring.
3. Track company-specific announcement timelines and corporate event lifecycles.
4. Calculate **ETF look-through exposures** using verified fund holdings (e.g., Satrix Top 40, Satrix Resi, Satrix Fini).
5. Simulate hypothetical security price movements in a **Price-Shock Scenario Lab** with strict regulatory disclaimers.
6. Explore entity relationships visually in an interactive **Knowledge Graph Visualizer**.

---

## 2. Graph Schema & Relationship Data Model

```mermaid
graph TD
    JSECategory["JSECategory<br/>(code, name, ICB classification)"]
    Company["Company<br/>(ticker, name, country, primary_category)"]
    Security["Security<br/>(key, ticker, exchange, isin, currency)"]
    SENSAnnouncement["SENSAnnouncement<br/>(id, headline, publication_datetime, price_sensitive, hash)"]
    CorporateEvent["CorporateEvent<br/>(event_id, event_type, effective_date, status)"]
    SourceDocument["SourceDocument<br/>(source_id, source_url, publisher, licensing_status)"]
    ETF["ETF<br/>(ticker, name, fund_type, provider)"]

    Company -->|BELONGS_TO| JSECategory
    Company -->|HAS_SECURITY| Security
    Company -->|PUBLISHED| SENSAnnouncement
    SENSAnnouncement -->|REPORTS_EVENT| CorporateEvent
    SENSAnnouncement -->|HAS_SOURCE| SourceDocument
    ETF -->|HOLDS {weight_pct, effective_date}| Security
    Company -.->|RELATED_TO {relationship_type}| Company
```

### Entity Properties:

#### 1. `JSECategory`
- `code` (String, Unique): e.g., `"JSE-RES"`, `"JSE-FIN"`, `"JSE-TECH"`
- `name` (String): e.g., `"Mining & Resources"`
- `description` (String): Sector coverage details
- `source` (String): `"FTSE/JSE Industry Classification Benchmark (ICB)"`
- `last_updated` (ISO Timestamp)

#### 2. `Company`
- `ticker` (String, Unique): e.g., `"GFI"`, `"NPN"`, `"FSR"`
- `name` (String): Legal entity name
- `registration_number` (String, optional)
- `country` (String): ISO 2-letter code (e.g., `"ZA"`)
- `primary_category` (String): Reference to primary category code
- `website` (String): Investor relations portal
- `last_updated` (ISO Timestamp)

#### 3. `Security`
- `key` (String, Unique): e.g., `"JSE:GFI"`, `"JSE:NPN"`
- `ticker` (String): Base share code
- `exchange` (String): `"JSE"`
- `isin` (String, optional): International Securities Identification Number
- `currency` (String): `"ZAR"`
- `instrument_type` (String): `"Ordinary Share"`, `"Depository Receipt"`
- `status` (String): `"Active"`

#### 4. `SENSAnnouncement`
- `id` (String, Unique): Canonical identifier, e.g., `"SENS-2026-GFI-001"`
- `headline` (String): Official headline text
- `body_text` (String): Full announcement narrative
- `publication_datetime` (ISO Timestamp)
- `announcement_type` (String): Classified taxonomy type
- `category` (String): Secondary market category tag
- `price_sensitive` (Boolean): Provenance-backed sensitivity indicator
- `source_url` (String): Official JSE SENS publication URL
- `document_hash` (String, Unique): SHA-256 hash for deduplication
- `ingested_at` (ISO Timestamp)
- `classification_confidence` (Float): 0.0 to 1.0 confidence score

#### 5. `CorporateEvent`
- `event_id` (String, Unique): e.g., `"EVT-2026-GFI-001"`
- `event_type` (String): Controlled taxonomy type
- `event_date` (ISO Timestamp)
- `effective_date` (ISO Timestamp, optional)
- `status` (String): `"DECLARED"`, `"PENDING"`, `"COMPLETED"`
- `description` (String)

#### 6. `SourceDocument`
- `source_id` (String, Unique): e.g., `"SRC-2026-GFI-001"`
- `source_url` (String)
- `publisher` (String): `"JSE SENS Feed"`
- `publication_datetime` (ISO Timestamp)
- `retrieved_at` (ISO Timestamp)
- `content_hash` (String): SHA-256 payload digest
- `licensing_status` (String): `"JSE_LICENSED_DISTRIBUTION"`

#### 7. `ETF`
- `ticker` (String, Unique): e.g., `"STX40"`, `"STXRES"`, `"STXFIN"`
- `name` (String): Formal fund name
- `fund_type` (String): `"Index Tracking ETF"`
- `provider` (String): `"Satrix Investments"`
- `last_updated` (ISO Timestamp)

---

## 3. Parameterized Cypher Queries (A to H)

All queries are executed with managed read transactions and parameterized inputs to protect against injection:

### Query A: Announcements by Category
```cypher
MATCH (cat:JSECategory {code: $category_code})<-[:BELONGS_TO]-(c:Company)-[:PUBLISHED]->(a:SENSAnnouncement)
OPTIONAL MATCH (a)-[:REPORTS_EVENT]->(e:CorporateEvent)
RETURN a.id AS id,
       a.headline AS headline,
       a.body_text AS body_text,
       a.publication_datetime AS publication_datetime,
       a.announcement_type AS announcement_type,
       a.price_sensitive AS price_sensitive,
       a.source_url AS source_url,
       c.ticker AS company_ticker,
       c.name AS company_name
ORDER BY a.publication_datetime DESC
LIMIT $limit
```

### Query B: Latest Announcements Across Tracked Companies
```cypher
MATCH (c:Company)-[:PUBLISHED]->(a:SENSAnnouncement)
OPTIONAL MATCH (c)-[:BELONGS_TO]->(cat:JSECategory)
RETURN a.id AS id,
       a.headline AS headline,
       a.publication_datetime AS publication_datetime,
       a.announcement_type AS announcement_type,
       a.price_sensitive AS price_sensitive,
       c.ticker AS company_ticker,
       c.name AS company_name,
       cat.name AS category_name
ORDER BY a.publication_datetime DESC
SKIP $skip LIMIT $limit
```

### Query C: Company Announcement & Event Timeline
```cypher
MATCH (c:Company {ticker: $company_ticker})-[:PUBLISHED]->(a:SENSAnnouncement)
OPTIONAL MATCH (a)-[:REPORTS_EVENT]->(e:CorporateEvent)
RETURN a.id AS id,
       a.headline AS headline,
       a.publication_datetime AS publication_datetime,
       a.announcement_type AS announcement_type,
       a.price_sensitive AS price_sensitive,
       e.event_type AS event_type,
       e.effective_date AS effective_date
ORDER BY a.publication_datetime DESC
```

### Query D: Event Distribution Aggregations
```cypher
MATCH (a:SENSAnnouncement)
RETURN a.announcement_type AS event_type,
       count(a) AS total_count,
       sum(CASE WHEN a.price_sensitive = true THEN 1 ELSE 0 END) AS price_sensitive_count
ORDER BY total_count DESC
```

### Query E: ETF Look-Through Exposure Calculation
```cypher
MATCH (c:Company {ticker: $company_ticker})-[:HAS_SECURITY]->(s:Security)<-[h:HOLDS]-(etf:ETF)
RETURN etf.ticker AS etf_ticker,
       etf.name AS etf_name,
       s.key AS security_key,
       h.weight_pct AS weight_pct,
       h.effective_date AS effective_date
ORDER BY h.weight_pct DESC
```

### Query F: Category Announcement Concentration
```cypher
MATCH (cat:JSECategory {code: $category_code})<-[:BELONGS_TO]-(c:Company)-[:PUBLISHED]->(a:SENSAnnouncement)
RETURN c.ticker AS company_ticker,
       c.name AS company_name,
       count(a) AS announcement_count
ORDER BY announcement_count DESC
```

### Query G: Verified Company Relationships
```cypher
MATCH (c1:Company)-[r:RELATED_TO]->(c2:Company)
RETURN c1.ticker AS source_ticker,
       r.relationship_type AS relationship_type,
       c2.ticker AS target_ticker
```

### Query H: Data Quality & Ingestion Monitoring
```cypher
MATCH (a:SENSAnnouncement)
WHERE NOT (a)<-[:PUBLISHED]-(:Company) OR a.source_url IS NULL
RETURN count(a) AS unlinked_or_invalid_announcements
```

---

## 4. Controlled Event Taxonomy Engine (16 Categories)

The classification pipeline matches announcement content against an institutional-grade, multi-pattern regex rule set with confidence scoring and price-sensitivity provenance:

| Taxonomy Class | Typical Keywords | Default Price Sensitivity |
| :--- | :--- | :--- |
| **Financial Results** | Annual results, interim results, audited financial report | **True** |
| **Trading Statements** | Trading statement, headline earnings per share, HEPS move | **True** |
| **Dividends & Distributions** | Dividend declaration, scrip dividend, gross distribution | **True** |
| **Dividend Changes** | Distribution revision, cancellation, timing change | **True** |
| **Earnings Guidance** | Earnings guidance, forecast update, forward-looking range | **True** |
| **Cautionary Announcements** | Cautionary announcement, renewal of cautionary | **True** |
| **Acquisitions & Disposals** | Acquisition of shares, disposal of asset, sale of division | **True** |
| **Mergers & Takeovers** | Scheme of arrangement, mandatory offer, merger approval | **True** |
| **Rights Offers & Capital** | Rights offer, claw-back offer, accelerated bookbuild | **True** |
| **Share Buybacks** | General repurchase of shares, odd-lot offer | **False** |
| **Board & Executive Changes** | Directorate changes, resignation of CFO, CEO appointment | **False** |
| **Operational Updates** | Production report, drilling update, operational progress | **False** |
| **Regulatory & Legal** | Competition tribunal, FSCA notification, litigation | **True** |
| **Debt & Funding** | Domestic medium-term note, tap issue, syndicated facility | **False** |
| **Listing Notices** | Listing of new shares, voluntary delisting, suspension | **True** |
| **Other / Unclassified** | General corporate notifications (Provisional) | **False** |

---

## 5. ETF Look-Through Exposure & Scenario Lab

### Formulas:
1. **Direct Look-Through Exposure (%)**:
   $$\text{Estimated ETF Exposure (\%)} = \text{Verified Holding Weight (\%)} = w_i$$
2. **Hypothetical Portfolio Contribution (%)**:
   $$\Delta P_{\text{ETF}} (\%) = \frac{w_i \times r_i}{100}$$
   *(where $w_i$ is the verified holding weight in %, and $r_i$ is the assumed security price shock in %)*

### Regulatory Disclaimer:
> **Scenario calculation only.** This simulation models hypothetical direct look-through contribution based on the latest available constituent holding weights. It does not infer future market performance, guarantee portfolio returns, or account for intraday tracking error, trading friction, index rebalancing, or currency hedge adjustments.

---

## 6. REST API Contract Endpoints

All endpoints are hosted at `/api/sens/*` and available through the Node.js reverse proxy on port 8080:

| HTTP Method | Path | Description | Access |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/sens/health` | Graph database connectivity and engine health | Public |
| `GET` | `/api/sens/categories` | Tracked JSE industry categories with metrics | Public |
| `GET` | `/api/sens/categories/{code}/companies` | Constituent companies in selected category | Public |
| `GET` | `/api/sens/categories/{code}/announcements` | Announcements from category companies | Public |
| `GET` | `/api/sens/announcements` | Search, filter, and paginate SENS announcements | Public |
| `GET` | `/api/sens/announcements/{id}` | Detailed announcement view with provenance | Public |
| `GET` | `/api/sens/announcements/{id}/etf-exposure` | Look-through ETF holdings affected by announcement | Public |
| `GET` | `/api/sens/companies/{ticker}/announcements`| Chronological timeline of company announcements | Public |
| `GET` | `/api/sens/companies/{ticker}/etf-exposure` | ETFs holding company securities with weights | Public |
| `GET` | `/api/sens/etfs/{ticker}/announcements` | Announcements for all underlying holdings in an ETF | Public |
| `GET` | `/api/sens/analytics/event-distribution` | Distribution aggregated by event type & sensitivity | Public |
| `GET` | `/api/sens/analytics/graph-overview` | Complete nodes and relationships payload for canvas | Public |
| `GET` | `/api/sens/ingestion/status` | Pipeline metrics, duplicate counts, sync timestamp | Public |
| `POST`| `/api/sens/ingestion/run` | Trigger idempotent graph ingestion and seeding | **Admin Key Required** |

---

## 7. Execution & Verification

### Running the Test Suite:
```bash
# Automated Graph & API Test Suite (52 tests)
npm run test:sens
# or directly:
python tests/test_sens_graph.py
```

### Running the Database Setup Script:
```bash
python sens_graph/setup_neo4j.py --seed
```

### Acceptance Test Results:
- **Test Suite Result:** 52 Tests Passed, 0 Failures.
- **Browser Verification:** Tested and visually confirmed in headless Chrome across all 4 tabs (`sens.html`).
- **Idempotence:** Verified that running seed repeatedly creates 0 duplicate entities.
- **Integrity:** Existing ETF Analyzer features, pricing models, and backtester remain completely unaffected.
