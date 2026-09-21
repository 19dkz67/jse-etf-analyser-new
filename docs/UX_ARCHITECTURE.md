# JSE ETF INVESTMENT INTELLIGENCE PLATFORM
## UX/UI DESIGN & INTERACTION ARCHITECTURE

**Document Version:** 1.0.0  
**Status:** Approved  
**Visual Aesthetic:** Institutional Financial Terminal (Bloomberg/FactSet precision with modern dark/light glassmorphism)  
**Supported Modes:** Dark Theme (Default), Light Theme (Institutional White/Slate), System Preference  
**Typography:** Outfit / Inter (Google Fonts) with Tabular Numerics (`font-variant-numeric: tabular-nums`)  

---

### 1. Visual Hierarchy & Design System Tokens

```css
:root {
  /* Surface hierarchy */
  --bg-app: #070a13;             /* Deep terminal obsidian */
  --bg-panel: #0d121f;           /* Elevated workstation card */
  --bg-surface: #131b2e;         /* Interactive input / table row */
  --border-color: rgba(255, 255, 255, 0.08);

  /* Primary Accent & Data Accents */
  --accent: #00f2fe;             /* Electric Cyan (Primary brand & links) */
  --accent-secondary: #4facfe;   /* Blue gradient companion */
  --gain: #10b981;               /* Emerald Green for positive return */
  --loss: #ef4444;               /* Crimson Red for negative return */
  --warning: #f59e0b;            /* Amber for delayed data or warning flags */
  --purple: #a855f7;             /* Regal Purple for AI & Quantitative badges */

  /* Text Contrast Hierarchy */
  --text-primary: #f8fafc;
  --text-secondary: #94a3b8;
  --text-muted: #64748b;
}

[data-theme="light"] {
  --bg-app: #f8fafc;
  --bg-panel: #ffffff;
  --bg-surface: #f1f5f9;
  --border-color: rgba(0, 0, 0, 0.08);
  --text-primary: #0f172a;
  --text-secondary: #475569;
  --text-muted: #94a3b8;
  --accent: #0284c7;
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
  ├─ Dividends & Income (dividends.html)
  └─ SENS & Alerts (sens.html)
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
5. **Universal Command Palette (`Ctrl+K`):** Instant overlay to search all 142 JSE ETFs, jump to any analytical tool, or trigger quick actions with full keyboard support.

---

### 4. Responsive Breakpoints & Accessibility

- **Desktop (>= 1200px):** Multi-column dashboard layouts, comprehensive data tables, interactive Chart.js canvases with crosshairs.
- **Tablet (768px – 1199px):** Collapsible sidebar, horizontal scroll containers for dense data grids.
- **Mobile (<= 767px):** Single-column stacked cards, bottom navigation drawer, prioritised executive summary metrics.
- **WCAG 2.1 AA Compliance:** Minimum 4.5:1 contrast ratio for normal text, visible keyboard focus rings (`:focus-visible`), and ARIA landmarks (`role="region"`, `aria-label`). Color is never the sole signifier of financial gain or loss (accompanied by `+` / `-` symbols and icons).
