# JSE ETF INVESTMENT INTELLIGENCE PLATFORM
## UX/UI DESIGN & INTERACTION ARCHITECTURE

**Document Version:** 1.2.0  
**Status:** Approved (Matched to `jse-ai-agents` Sandton Obsidian & Sovereign Gold Palette)  
**Visual Aesthetic:** Sandton Obsidian & Sovereign Gold (Dark Default) + Highveld Broadsheet Paper & Heritage Brass (Light Mode)  
**Supported Modes:** Obsidian Dark Theme (Default), Highveld Ivory Light Theme  
**Typography:** Plus Jakarta Sans (Display) & IBM Plex Sans (Body) with Tabular Numerics (`font-variant-numeric: tabular-nums`)  

---

### 1. Visual Hierarchy & Design System Tokens

```css
:root {
  /* Sandton Obsidian Surfaces */
  --surface-canvas: #0b0d10;
  --surface-panel: #11141a;
  --surface-subtle: #171b23;
  --surface-hover: #1d222c;
  --border-hairline: #232933;
  --border-strong: #313947;

  /* Sovereign Gold & Market Semantics */
  --accent: #d4a84b;
  --accent-hover: #e2bc69;
  --gain: #2ec282;
  --loss: #e55661;
  --warning: #d4a84b;

  /* Ink Contrast Hierarchy */
  --ink-primary: #f3f1ec;
  --ink-secondary: #c7cad1;
  --ink-muted: #9299a6;
}

[data-theme="light"] {
  --surface-canvas: #f5f3ee;
  --surface-panel: #ffffff;
  --surface-subtle: #ece9e1;
  --border-hairline: #dad5ca;
  --ink-primary: #15171c;
  --ink-secondary: #4b5260;
  --ink-muted: #6c7382;
  --accent: #9a7420;
}
```

---

### 2. Grouped Navigation Architecture

All 17 route headers and sidebars feature synchronized, grouped navigation:

```
COMMAND
  └─ Command Centre (dashboard.html)
DISCOVER
  ├─ ETF Explorer (explorer.html)
  ├─ Compare ETFs (compare.html)
  └─ ETF Screener (screener.html)
BUILD
  ├─ Portfolio Builder (portfolios.html)
  └─ Portfolio Optimizer (optimizer.html)
ANALYSE
  ├─ ETF Analytics & Intelligence (analytics.html)
  ├─ Portfolio X-Ray (xray.html)
  └─ Overlap & Exposure (overlap.html)
QUANT
  ├─ Backtester (backtester.html)
  ├─ Efficient Frontier (frontier.html)
  └─ Advanced Quant (quant.html)
MONITOR
  ├─ Portfolio Tracker (tracker.html)
  ├─ TFSA Tracker (tfsa.html)
  ├─ Portfolio P&L & Holdings Pie (pnl.html)
  ├─ Dividends & Income (dividends.html)
  ├─ Alerts & 13 Triggers (alerts.html)  [Shortcut: g then a]
  ├─ SENS & Alerts (sens.html)
  ├─ Data Quality Centre (data-quality.html)
  └─ Investment Reports Studio (reports.html)
MARKET
  └─ Currencies & Indexes (currencies.html)
LEARN
  └─ Help & Methodology Centre (help.html)
```

---

### 3. Accessible Component Library

1. **`MetricCard`:** Displays metric title, bold tabular numerical value, delta indicator, data date, and an inline `(?)` icon that triggers the contextual methodology modal.
2. **`DataTable`:** Accessible semantic table with `<thead>`, sortable column headers (`aria-sort`), sticky header styling, and zebra striping.
3. **`FreshnessBadge`:** Visual indicator (`🟢 Current`, `🟡 Delayed`, `🔴 Stale`) with clickable popover detailing exact data provenance and update history.
4. **`AllocationSlider` & 100% Validation Guard:** Sliders bound to numeric percentage inputs with real-time feedback ensuring the aggregate sum strictly equals 100.00%.
5. **Universal Command Palette (`Ctrl+K`) & Client/Portfolio Switcher (`Alt+P`):** Instant overlay to search all 150+ JSE ETFs, jump to any analytical tool (including Alerts & 13 Triggers via `g then a`), switch clients/portfolios (`Alt+P`), or trigger quick actions with full keyboard support.
6. **Cascading 2-Level ETF Taxonomy Picker (`taxonomyPicker.js`):** Non-destructive institutional popover selector across Alerts, Explorer, Builder, and Compare grouping ETFs by Asset Class (Level 1 tabs) and Geography/Strategy (Level 2 chips) with live search and keyboard navigation.

---

### 4. Responsive Breakpoints & Accessibility

- **Desktop (>= 1200px):** Multi-column dashboard layouts, comprehensive data tables, interactive Chart.js canvases with crosshairs.
- **Tablet (768px – 1199px):** Collapsible sidebar, horizontal scroll containers for dense data grids.
- **Mobile (<= 767px):** Single-column stacked cards, bottom navigation drawer, prioritised executive summary metrics.
- **WCAG 2.1 AA Compliance:** Minimum 4.5:1 contrast ratio for normal text, visible keyboard focus rings (`:focus-visible`), and ARIA landmarks (`role="region"`, `aria-label`). Color is never the sole signifier of financial gain or loss (accompanied by `+` / `-` symbols and icons).
