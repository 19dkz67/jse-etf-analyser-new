"""
JSE ETF Holding Overlap Analyzer
=================================
Calculates and visualises the underlying-holding overlap across multiple
JSE-listed ETFs.  Data source: local_historical_holdings.json (already
present in this repository).

Usage
-----
    python etf_overlap_analyzer.py                         # analyse all ETFs
    python etf_overlap_analyzer.py STX40 STXFIN STXCAP    # specific subset
    python etf_overlap_analyzer.py --top 15                # limit to 15 ETFs

Dependencies
------------
    pip install matplotlib seaborn pandas numpy networkx
"""

import json
import sys
import argparse
import itertools
from pathlib import Path
from collections import defaultdict

import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
import matplotlib.patches as mpatches
import matplotlib.gridspec as gridspec
from matplotlib.colors import LinearSegmentedColormap
import seaborn as sns

# -- optional networkx ---------------------------------------------------------
try:
    import networkx as nx
    HAS_NX = True
except ImportError:
    HAS_NX = False
    print("networkx not installed - network graph will be skipped.")

# -----------------------------------------------------------------------------
# Palette & style
# -----------------------------------------------------------------------------
DARK_BG     = "#0f1117"
PANEL_BG    = "#1a1d27"
ACCENT      = "#5b8dee"
ACCENT2     = "#e8625a"
ACCENT3     = "#54d4a0"
TEXT_COLOR  = "#e2e8f0"
GRID_COLOR  = "#2d3246"
MUTED_TEXT  = "#8892a4"

# Custom diverging colourmap  (dark -> accent blue)
OVERLAP_CMAP = LinearSegmentedColormap.from_list(
    "overlap",
    ["#0f1117", "#1c2f5e", "#2d5fad", "#5b8dee", "#9dc4f8"],
    N=256,
)

# Global matplotlib defaults
plt.rcParams.update({
    "figure.facecolor":  DARK_BG,
    "axes.facecolor":    PANEL_BG,
    "axes.edgecolor":    GRID_COLOR,
    "axes.labelcolor":   TEXT_COLOR,
    "axes.grid":         True,
    "grid.color":        GRID_COLOR,
    "grid.linewidth":    0.5,
    "text.color":        TEXT_COLOR,
    "xtick.color":       MUTED_TEXT,
    "ytick.color":       MUTED_TEXT,
    "font.family":       "DejaVu Sans",
    "font.size":         9,
    "legend.facecolor":  PANEL_BG,
    "legend.edgecolor":  GRID_COLOR,
    "legend.labelcolor": TEXT_COLOR,
})

# -----------------------------------------------------------------------------
# Noise-filter: holdings rows that are meta-data, not actual securities
# -----------------------------------------------------------------------------
EXCLUDED_NAMES = {
    "securities lending ratio", "total expense", "transaction costs",
    "total investment charge", "1 year total expense", "ter",
    "performance fee", "annual management fee",
}

def is_valid_holding(name: str) -> bool:
    return name.strip().lower() not in EXCLUDED_NAMES


# -----------------------------------------------------------------------------
# Data loading
# -----------------------------------------------------------------------------

def load_holdings(path, tickers=None):
    """
    Returns {ticker: {holding_name: weight_pct}} for ETFs with at least 1 valid holding.
    """
    with open(path, encoding="utf-8") as f:
        raw = json.load(f)

    # De-duplicate - keep the most-recent entry per ticker
    seen = {}
    for entry in raw:
        t = entry["ticker"]
        if t not in seen or entry["quarter_date"] > seen[t]["quarter_date"]:
            seen[t] = entry

    result = {}
    for t, entry in seen.items():
        if tickers and t not in tickers:
            continue
        holdings = {
            h["name"].strip(): float(h["weight"])
            for h in entry["holdings"]
            if is_valid_holding(h["name"]) and float(h.get("weight", 0)) > 0
        }
        if holdings:
            result[t] = holdings

    return result


# -----------------------------------------------------------------------------
# Overlap metrics
# -----------------------------------------------------------------------------

def normalise_weights(holdings):
    """Scale weights so they sum to 100 (relevant for top-10-only data)."""
    total = sum(holdings.values())
    if total == 0:
        return holdings
    return {k: v / total * 100 for k, v in holdings.items()}


def weight_overlap(h1, h2):
    """
    Weighted overlap = sum of min(w_i_A, w_i_B) across all common holdings,
    expressed as a percentage. Result in [0, 100].
    """
    n1 = normalise_weights(h1)
    n2 = normalise_weights(h2)
    common = set(n1) & set(n2)
    overlap_raw = sum(min(n1[k], n2[k]) for k in common)
    return round(overlap_raw, 2)


def jaccard_overlap(h1, h2):
    """Name-based Jaccard similarity [0, 1]."""
    s1, s2 = set(h1), set(h2)
    union = s1 | s2
    if not union:
        return 0.0
    return round(len(s1 & s2) / len(union), 4)


def build_overlap_matrix(etf_holdings):
    """Build weighted-overlap and Jaccard DataFrames (ETF x ETF)."""
    tickers = sorted(etf_holdings.keys())
    n = len(tickers)
    w_mat = np.zeros((n, n))
    j_mat = np.zeros((n, n))

    for i, t1 in enumerate(tickers):
        for j, t2 in enumerate(tickers):
            if i == j:
                w_mat[i, j] = 100.0
                j_mat[i, j] = 1.0
            elif i < j:
                w = weight_overlap(etf_holdings[t1], etf_holdings[t2])
                jc = jaccard_overlap(etf_holdings[t1], etf_holdings[t2])
                w_mat[i, j] = w_mat[j, i] = w
                j_mat[i, j] = j_mat[j, i] = jc

    w_df = pd.DataFrame(w_mat, index=tickers, columns=tickers)
    j_df = pd.DataFrame(j_mat, index=tickers, columns=tickers)
    return w_df, j_df


def holding_frequency(etf_holdings):
    """How many ETFs contain each holding?"""
    freq = defaultdict(int)
    for holdings in etf_holdings.values():
        for name in holdings:
            freq[name] += 1
    return pd.Series(freq).sort_values(ascending=False)


def aggregate_exposure(etf_holdings):
    """Sum of weights across all ETFs for each holding (average exposure proxy)."""
    total = defaultdict(float)
    for holdings in etf_holdings.values():
        norm = normalise_weights(holdings)
        for name, w in norm.items():
            total[name] += w
    return pd.Series(total).sort_values(ascending=False)


# -----------------------------------------------------------------------------
# Figure 1 - Weighted Overlap Heatmap
# -----------------------------------------------------------------------------

def plot_overlap_heatmap(w_df, ax):
    n = len(w_df)
    data = w_df.values.copy()
    np.fill_diagonal(data, np.nan)  # hide self-overlap visually

    im = ax.imshow(data, cmap=OVERLAP_CMAP, vmin=0, vmax=80, aspect="auto")

    # Cell annotations
    for i in range(n):
        for j in range(n):
            if i == j:
                ax.text(j, i, "---", ha="center", va="center",
                        fontsize=7, color=MUTED_TEXT)
            else:
                val = w_df.iloc[i, j]
                colour = "white" if val > 30 else MUTED_TEXT
                ax.text(j, i, f"{val:.0f}%", ha="center", va="center",
                        fontsize=6.5, color=colour, fontweight="bold" if val > 50 else "normal")

    tickers = list(w_df.columns)
    ax.set_xticks(range(n))
    ax.set_yticks(range(n))
    ax.set_xticklabels(tickers, rotation=45, ha="right", fontsize=8)
    ax.set_yticklabels(tickers, fontsize=8)

    # Colourbar
    cbar = plt.colorbar(im, ax=ax, fraction=0.03, pad=0.02)
    cbar.set_label("Weighted Overlap (%)", color=TEXT_COLOR, fontsize=9)
    cbar.ax.yaxis.set_tick_params(color=MUTED_TEXT)
    plt.setp(cbar.ax.yaxis.get_ticklabels(), color=MUTED_TEXT)

    ax.set_title("Weighted Holding Overlap Between ETFs", color=TEXT_COLOR,
                 fontsize=12, fontweight="bold", pad=12)
    ax.set_xlabel("ETF Ticker", color=MUTED_TEXT, fontsize=9)
    ax.set_ylabel("ETF Ticker", color=MUTED_TEXT, fontsize=9)


# -----------------------------------------------------------------------------
# Figure 2 - Top shared holdings (frequency + aggregate weight)
# -----------------------------------------------------------------------------

def plot_top_shared_holdings(freq, agg, ax_freq, ax_agg, top_n=15):
    # Only show holdings that appear in at least 2 ETFs
    shared = freq[freq >= 2].head(top_n)
    labels = list(shared.index)
    counts = shared.values

    # Frequency bar chart
    colours = [
        ACCENT3 if c == counts.max() else
        ACCENT if c >= counts.max() * 0.7 else
        ACCENT2
        for c in counts
    ]
    bars = ax_freq.barh(labels, counts, color=colours, edgecolor="none", height=0.65)
    for bar, val in zip(bars, counts):
        ax_freq.text(bar.get_width() + 0.05, bar.get_y() + bar.get_height() / 2,
                     f"{val}", va="center", ha="left", fontsize=8,
                     color=TEXT_COLOR, fontweight="bold")

    ax_freq.set_xlim(0, counts.max() * 1.25)
    ax_freq.invert_yaxis()
    ax_freq.set_xlabel("Number of ETFs", color=MUTED_TEXT, fontsize=9)
    ax_freq.set_title("Holdings Appearing in Multiple ETFs", color=TEXT_COLOR,
                      fontsize=11, fontweight="bold", pad=10)
    ax_freq.tick_params(axis="y", labelsize=8)
    ax_freq.set_axisbelow(True)

    # Aggregate weight bar chart
    agg_sub = agg.loc[labels]
    ax_agg.barh(labels, agg_sub.values, color=ACCENT, edgecolor="none",
                height=0.65, alpha=0.85)
    for i, val in enumerate(agg_sub.values):
        ax_agg.text(val + 0.3, i, f"{val:.1f}%", va="center", ha="left",
                    fontsize=8, color=TEXT_COLOR)

    ax_agg.set_xlim(0, agg_sub.max() * 1.25)
    ax_agg.invert_yaxis()
    ax_agg.set_yticks(range(len(labels)))
    ax_agg.set_yticklabels([])
    ax_agg.set_xlabel("Cumulative Allocated Weight (%)", color=MUTED_TEXT, fontsize=9)
    ax_agg.set_title("Total Allocated Weight Across All ETFs", color=TEXT_COLOR,
                     fontsize=11, fontweight="bold", pad=10)
    ax_agg.set_axisbelow(True)


# -----------------------------------------------------------------------------
# Figure 3 - Pair-level overlap ranked bar
# -----------------------------------------------------------------------------

def plot_pair_overlap_bars(w_df, ax, top_n=20):
    tickers = list(w_df.columns)
    pairs = []
    for i, t1 in enumerate(tickers):
        for j, t2 in enumerate(tickers):
            if j <= i:
                continue
            pairs.append((f"{t1} / {t2}", w_df.loc[t1, t2]))

    pairs.sort(key=lambda x: x[1], reverse=True)
    pairs = pairs[:top_n]

    labels = [p[0] for p in pairs]
    values = [p[1] for p in pairs]

    gradient = np.linspace(0.3, 1.0, len(values))
    bar_colours = [plt.cm.Blues(g) for g in reversed(gradient)]

    bars = ax.barh(labels, values, color=bar_colours, edgecolor="none", height=0.65)
    for bar, val in zip(bars, values):
        ax.text(bar.get_width() + 0.5, bar.get_y() + bar.get_height() / 2,
                f"{val:.1f}%", va="center", ha="left", fontsize=8,
                color=TEXT_COLOR, fontweight="bold")

    ax.set_xlim(0, max(values) * 1.2 if values else 100)
    ax.invert_yaxis()
    ax.set_xlabel("Weighted Overlap (%)", color=MUTED_TEXT, fontsize=9)
    ax.set_title(f"Top {top_n} Most-Overlapping ETF Pairs", color=TEXT_COLOR,
                 fontsize=12, fontweight="bold", pad=10)
    ax.tick_params(axis="y", labelsize=7.5)
    ax.set_axisbelow(True)


# -----------------------------------------------------------------------------
# Figure 4 - Bubble / dot matrix
# -----------------------------------------------------------------------------

def plot_dot_matrix(etf_holdings, freq, ax, top_holdings=20):
    """Bubble matrix: rows = top shared holdings, cols = ETFs."""
    shared_holdings = freq[freq >= 2].head(top_holdings).index.tolist()
    etf_list = sorted(etf_holdings.keys())

    # Build matrix
    mat = pd.DataFrame(0.0, index=shared_holdings, columns=etf_list)
    for etf in etf_list:
        norm = normalise_weights(etf_holdings[etf])
        for h in shared_holdings:
            if h in norm:
                mat.loc[h, etf] = norm[h]

    x_pos = {etf: i for i, etf in enumerate(etf_list)}
    y_pos = {h: i for i, h in enumerate(shared_holdings)}

    max_w = mat.values.max()
    ax.set_facecolor(PANEL_BG)

    for h in shared_holdings:
        for etf in etf_list:
            val = mat.loc[h, etf]
            if val > 0:
                size = (val / max_w) * 900 + 30
                alpha = 0.4 + 0.6 * (val / max_w)
                ax.scatter(x_pos[etf], y_pos[h], s=size, color=ACCENT,
                           alpha=alpha, edgecolors="none", zorder=3)
                if val >= 3:
                    ax.text(x_pos[etf], y_pos[h], f"{val:.1f}",
                            ha="center", va="center", fontsize=5.5,
                            color="white", fontweight="bold")

    ax.set_xticks(range(len(etf_list)))
    ax.set_xticklabels(etf_list, rotation=45, ha="right", fontsize=7.5)
    ax.set_yticks(range(len(shared_holdings)))
    ax.set_yticklabels(shared_holdings, fontsize=7.5)
    ax.set_xlim(-0.5, len(etf_list) - 0.5)
    ax.set_ylim(-0.5, len(shared_holdings) - 0.5)
    ax.invert_yaxis()
    ax.set_title("Holding Weight Distribution Across ETFs (bubble size = % weight)",
                 color=TEXT_COLOR, fontsize=11, fontweight="bold", pad=10)
    ax.grid(True, color=GRID_COLOR, linewidth=0.4)


# -----------------------------------------------------------------------------
# Figure 5 - Network graph (requires networkx)
# -----------------------------------------------------------------------------

def plot_network(w_df, ax, threshold=20.0):
    if not HAS_NX:
        ax.text(0.5, 0.5, "networkx not installed\npip install networkx",
                ha="center", va="center", transform=ax.transAxes,
                color=MUTED_TEXT, fontsize=11)
        ax.set_title("ETF Overlap Network", color=TEXT_COLOR, fontsize=12)
        return

    G = nx.Graph()
    tickers = list(w_df.columns)
    G.add_nodes_from(tickers)

    for t1, t2 in itertools.combinations(tickers, 2):
        w = w_df.loc[t1, t2]
        if w >= threshold:
            G.add_edge(t1, t2, weight=w)

    if len(G.edges) == 0:
        ax.text(0.5, 0.5, f"No pairs with overlap >= {threshold}%",
                ha="center", va="center", transform=ax.transAxes,
                color=MUTED_TEXT, fontsize=11)
        ax.set_title("ETF Overlap Network", color=TEXT_COLOR, fontsize=12)
        return

    pos = nx.spring_layout(G, seed=42, k=2.5 / max(len(G.nodes) ** 0.5, 1))

    # Node sizes proportional to total overlap with neighbours
    node_sizes = []
    for t in G.nodes:
        nbrs = list(G.neighbors(t))
        total = sum(G[t][nb]["weight"] for nb in nbrs) if nbrs else 1
        node_sizes.append(100 + total * 4)

    # Edge widths
    edge_weights = [G[u][v]["weight"] for u, v in G.edges]
    max_ew = max(edge_weights) if edge_weights else 1
    edge_widths = [1 + 4 * (w / max_ew) for w in edge_weights]
    edge_alphas = [0.3 + 0.6 * (w / max_ew) for w in edge_weights]

    # Draw edges manually (for per-edge alpha)
    for (u, v), width, alpha in zip(G.edges, edge_widths, edge_alphas):
        x0, y0 = pos[u]
        x1, y1 = pos[v]
        ax.plot([x0, x1], [y0, y1], color=ACCENT, linewidth=width, alpha=alpha, zorder=1)

    # Draw nodes
    xs = [pos[t][0] for t in G.nodes]
    ys = [pos[t][1] for t in G.nodes]
    ax.scatter(xs, ys, s=node_sizes, color=ACCENT, edgecolors=DARK_BG,
               linewidths=1.5, zorder=3, alpha=0.9)

    # Labels
    for t in G.nodes:
        ax.text(pos[t][0], pos[t][1] + 0.06, t, ha="center", va="bottom",
                fontsize=7, color=TEXT_COLOR, fontweight="bold",
                bbox=dict(facecolor=DARK_BG, edgecolor="none", alpha=0.6, pad=1))

    ax.set_title(f"ETF Overlap Network  (edges >= {threshold}% weighted overlap)",
                 color=TEXT_COLOR, fontsize=11, fontweight="bold", pad=10)
    ax.axis("off")
    ax.set_facecolor(DARK_BG)


# -----------------------------------------------------------------------------
# Summary statistics
# -----------------------------------------------------------------------------

def print_summary(etf_holdings, w_df, freq):
    tickers = list(w_df.columns)
    n = len(tickers)

    print("\n" + "=" * 60)
    print("  JSE ETF HOLDING OVERLAP - SUMMARY")
    print("=" * 60)
    print(f"  ETFs analysed       : {n}")
    print(f"  Unique holdings     : {len(freq)}")
    print(f"  Shared holdings (>=2): {(freq >= 2).sum()}")

    # Top 5 pairs
    pairs = []
    for i, t1 in enumerate(tickers):
        for j, t2 in enumerate(tickers):
            if j <= i:
                continue
            pairs.append((t1, t2, w_df.loc[t1, t2]))
    pairs.sort(key=lambda x: x[2], reverse=True)

    print("\n  Most-overlapping pairs:")
    for t1, t2, w in pairs[:5]:
        print(f"    {t1:12s} / {t2:12s}  ->  {w:.1f}%")

    print("\n  Most widely held securities:")
    for name, count in freq.head(5).items():
        print(f"    {name:<30s}  ->  {count} ETFs")

    print("=" * 60 + "\n")


# -----------------------------------------------------------------------------
# Master layout
# -----------------------------------------------------------------------------

def _add_watermark(fig):
    fig.text(0.99, 0.01, "JSE ETF Analyzer  |  Data: local_historical_holdings.json",
             ha="right", va="bottom", fontsize=7, color=MUTED_TEXT, alpha=0.6)


def render_all(etf_holdings, output_file=None):
    w_df, j_df = build_overlap_matrix(etf_holdings)
    freq = holding_frequency(etf_holdings)
    agg  = aggregate_exposure(etf_holdings)

    print_summary(etf_holdings, w_df, freq)

    # -- Page 1: Heatmap + Network --------------------------------------------
    fig1 = plt.figure(figsize=(18, 9), facecolor=DARK_BG, layout="constrained")
    fig1.suptitle("JSE ETF  |  Underlying Holding Overlap Analysis",
                  color=TEXT_COLOR, fontsize=16, fontweight="bold", y=0.97)

    gs1 = gridspec.GridSpec(1, 2, figure=fig1, wspace=0.04)
    ax_heat = fig1.add_subplot(gs1[0, 0])
    ax_net  = fig1.add_subplot(gs1[0, 1])

    plot_overlap_heatmap(w_df, ax_heat)
    plot_network(w_df, ax_net, threshold=15.0)

    _add_watermark(fig1)

    # -- Page 2: Shared holdings bars ----------------------------------------
    fig2 = plt.figure(figsize=(16, 7), facecolor=DARK_BG, layout="constrained")
    fig2.suptitle("JSE ETF  |  Most Widely Shared Holdings",
                  color=TEXT_COLOR, fontsize=15, fontweight="bold", y=0.97)

    gs2 = gridspec.GridSpec(1, 2, figure=fig2, wspace=0.06)
    ax_freq = fig2.add_subplot(gs2[0, 0])
    ax_agg  = fig2.add_subplot(gs2[0, 1])

    plot_top_shared_holdings(freq, agg, ax_freq, ax_agg, top_n=15)

    _add_watermark(fig2)

    # -- Page 3: Pair ranked bars ---------------------------------------------
    fig3 = plt.figure(figsize=(14, 8), facecolor=DARK_BG)
    fig3.suptitle("JSE ETF  |  Pairwise Overlap Ranking",
                  color=TEXT_COLOR, fontsize=15, fontweight="bold", y=0.97)
    ax_pairs = fig3.add_subplot(111)
    plot_pair_overlap_bars(w_df, ax_pairs, top_n=20)
    _add_watermark(fig3)
    fig3.tight_layout(rect=[0, 0, 1, 0.93])

    # -- Page 4: Bubble / dot matrix ------------------------------------------
    fig4_h = max(6, len(freq[freq >= 2].head(20)) * 0.45 + 2)
    fig4_w = max(10, len(etf_holdings) * 0.9 + 3)
    fig4 = plt.figure(figsize=(fig4_w, fig4_h), facecolor=DARK_BG)
    fig4.suptitle("JSE ETF  |  Holding Weight Bubble Matrix",
                  color=TEXT_COLOR, fontsize=15, fontweight="bold", y=0.97)
    ax_bubble = fig4.add_subplot(111)
    plot_dot_matrix(etf_holdings, freq, ax_bubble, top_holdings=20)
    _add_watermark(fig4)
    fig4.tight_layout(rect=[0, 0, 1, 0.93])

    if output_file:
        from matplotlib.backends.backend_pdf import PdfPages
        with PdfPages(output_file) as pdf:
            for fig in [fig1, fig2, fig3, fig4]:
                pdf.savefig(fig, facecolor=DARK_BG, bbox_inches="tight")
                plt.close(fig)
        print(f"  Saved to {output_file}")
    else:
        plt.show()


# -----------------------------------------------------------------------------
# CLI entry point
# -----------------------------------------------------------------------------

def main():
    parser = argparse.ArgumentParser(
        description="JSE ETF Holding Overlap Analyzer",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "tickers", nargs="*", metavar="TICKER",
        help="Optional list of ETF tickers to include (default: all with holdings)",
    )
    parser.add_argument(
        "--top", type=int, default=None, metavar="N",
        help="Limit to first N ETFs (alphabetically)",
    )
    parser.add_argument(
        "--data", default="local_historical_holdings.json", metavar="FILE",
        help="Path to holdings JSON (default: local_historical_holdings.json)",
    )
    parser.add_argument(
        "--output", default=None, metavar="FILE",
        help="Save all charts to a PDF instead of showing interactively",
    )
    args = parser.parse_args()

    data_path = Path(args.data)
    if not data_path.exists():
        # Try relative to this script's location
        data_path = Path(__file__).parent / args.data
    if not data_path.exists():
        print(f"Error: cannot find holdings file '{args.data}'")
        sys.exit(1)

    tickers_filter = args.tickers if args.tickers else None
    etf_holdings = load_holdings(data_path, tickers=tickers_filter)

    if not etf_holdings:
        print("No ETFs with parseable holdings found. Check the JSON file.")
        sys.exit(1)

    if args.top:
        etf_holdings = dict(list(sorted(etf_holdings.items()))[:args.top])

    print(f"\n  Loaded {len(etf_holdings)} ETFs with holdings data.")
    render_all(etf_holdings, output_file=args.output)


if __name__ == "__main__":
    main()
