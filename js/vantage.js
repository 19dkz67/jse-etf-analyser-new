/**
 * js/vantage.js
 * Alpha Vantage Ticker Explorer Client controller.
 */

document.addEventListener("DOMContentLoaded", () => {
    // --- STATE MANAGEMENT ---
    let appState = {
        rawData: [],          // Array of { date, open, high, low, close, volume }
        filteredData: [],     // Filtered by keyword search
        sortColumn: 'date',   // Column to sort by
        sortDirection: 'desc', // 'asc' or 'desc'
        currentPage: 1,
        pageSize: 15,
        ticker: '',
        chartInstance: null
    };

    // --- DOM ELEMENT REFERENCES ---
    const searchForm = document.getElementById("search-form");
    const tickerInput = document.getElementById("ticker-input");
    const outputsizeSelect = document.getElementById("outputsize-select");
    const fetchBtn = document.getElementById("fetch-btn");
    const fetchStatus = document.getElementById("fetch-status");
    
    const welcomeState = document.getElementById("welcome-state");
    const dashboardState = document.getElementById("dashboard-state");
    const errorState = document.getElementById("error-state");
    const errorMessageText = document.getElementById("error-message-text");

    const kpiHigh = document.getElementById("kpi-high");
    const kpiLow = document.getElementById("kpi-low");
    const kpiAvg = document.getElementById("kpi-avg");
    const kpiChange = document.getElementById("kpi-change");
    const kpiVolume = document.getElementById("kpi-volume");

    const tableSearch = document.getElementById("table-search");
    const tableBody = document.getElementById("table-body");
    const paginationControls = document.getElementById("pagination-controls");
    const paginationInfo = document.getElementById("pagination-info");
    const downloadCsvBtn = document.getElementById("download-csv-btn");
    
    // Details Banner Elements
    const activeTickerDisplay = document.getElementById("active-ticker-display");
    const activeNameDisplay = document.getElementById("active-name-display");
    const simulatedBadge = document.getElementById("simulated-badge");
    
    // Sortable Table Headers
    const headers = document.querySelectorAll("#data-table th[data-sort]");

    // --- HELPERS ---
    function formatCurrency(val) {
        if (isNaN(val) || val === null) return "R--";
        return "R" + val.toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function formatNumber(val) {
        if (isNaN(val) || val === null) return "--";
        return val.toLocaleString('en-ZA');
    }

    function showStatus(text, type = 'info') {
        fetchStatus.className = `alert-box alert-${type}`;
        fetchStatus.innerHTML = ``;
        
        let iconName = 'info';
        if (type === 'error') iconName = 'alert-triangle';
        if (type === 'success') iconName = 'check-circle';
        
        const icon = document.createElement('i');
        icon.setAttribute('data-lucide', iconName);
        fetchStatus.appendChild(icon);
        
        const span = document.createElement('span');
        span.textContent = text;
        fetchStatus.appendChild(span);
        
        fetchStatus.classList.remove("hide");
        if (window.lucide) window.lucide.createIcons();
    }

    function hideStatus() {
        fetchStatus.classList.add("hide");
    }

    // --- FORM ACTIONS ---
    searchForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const inputVal = tickerInput.value.trim().toUpperCase();
        if (!inputVal) return;

        appState.ticker = inputVal;
        const size = outputsizeSelect.value;
        
        // Update UI Button
        fetchBtn.disabled = true;
        fetchBtn.innerHTML = `<div class="spinner"></div> <span>Fetching JSE Data...</span>`;
        hideStatus();

        try {
            console.log(`Sending API request for ${inputVal} (outputsize=${size})...`);
            const response = await fetch('/api/alpha-vantage-ohlcv', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ ticker: inputVal, outputsize: size })
            });

            const result = await response.json();

            if (!response.ok) {
                throw new Error(result.error || `Server responded with status ${response.status}`);
            }

            if (!result.series || result.series.length === 0) {
                throw new Error("No pricing series returned from Alpha Vantage.");
            }

            console.log(`Successfully retrieved ${result.series.length} data points.`);
            
            appState.rawData = result.series;
            appState.filteredData = [...result.series];
            appState.currentPage = 1;
            appState.sortColumn = 'date';
            appState.sortDirection = 'desc'; // Show newest first in table

            // Render components
            updateKPIs();
            renderChart();
            renderTable();

            // Update details banner
            if (activeTickerDisplay) activeTickerDisplay.textContent = `${inputVal}.JSE`;
            if (activeNameDisplay) activeNameDisplay.textContent = result.name || `${inputVal} JSE Equity`;
            if (simulatedBadge) {
                if (result.isSimulated) {
                    simulatedBadge.style.display = "inline-block";
                } else {
                    simulatedBadge.style.display = "none";
                }
            }

            welcomeState.classList.add("hide");
            errorState.classList.add("hide");
            dashboardState.classList.remove("hide");
            
            if (result.isSimulated) {
                showStatus(`⚠️ Alpha Vantage coverage or rate limit hit. Displaying simulated historical JSE data for ${inputVal}.JSE instead.`, 'warning');
            } else {
                showStatus(`Loaded JSE Ticker ${inputVal}.JSE successfully.`, 'success');
            }

        } catch (err) {
            console.error('[Fetch JSE Error]', err);
            errorMessageText.textContent = err.message;
            welcomeState.classList.add("hide");
            dashboardState.classList.add("hide");
            errorState.classList.remove("hide");
            showStatus(err.message, 'error');
        } finally {
            fetchBtn.disabled = false;
            fetchBtn.innerHTML = `<i data-lucide="search"></i> <span>Fetch Historical Data</span>`;
            if (window.lucide) window.lucide.createIcons();
        }
    });

    // --- KPI CALCULATION ---
    function updateKPIs() {
        const data = appState.rawData;
        if (data.length === 0) return;

        // High, Low, Total Volume, Sum for Average Close
        let high = -Infinity;
        let low = Infinity;
        let volSum = 0;
        let closeSum = 0;

        data.forEach(item => {
            if (item.high > high) high = item.high;
            if (item.low < low) low = item.low;
            volSum += item.volume;
            closeSum += item.close;
        });

        const avg = closeSum / data.length;

        // Calculate absolute and percentage change from oldest to newest record
        const oldest = data[0];
        const newest = data[data.length - 1];
        const changeAbs = newest.close - oldest.close;
        const changePct = oldest.close > 0 ? (changeAbs / oldest.close) * 100 : 0;

        // Populate HTML
        kpiHigh.textContent = formatCurrency(high);
        kpiLow.textContent = formatCurrency(low);
        kpiAvg.textContent = formatCurrency(avg);
        kpiVolume.textContent = formatNumber(volSum);

        const changeClass = changeAbs >= 0 ? 'kpi-change-positive' : 'kpi-change-negative';
        const changeSymbol = changeAbs >= 0 ? '+' : '';
        kpiChange.innerHTML = `<span class="${changeClass}">${changeSymbol}${formatCurrency(changeAbs)} (${changeSymbol}${changePct.toFixed(2)}%)</span>`;
    }

    // --- CHART.JS VISUALIZATION ---
    function renderChart() {
        const ctx = document.getElementById("vantageChart").getContext("2d");
        const isDark = document.documentElement.getAttribute("data-theme") !== "light";

        // Destroy existing chart instance
        if (appState.chartInstance) {
            appState.chartInstance.destroy();
        }

        // Prepare colors according to active theme
        const gridColor = isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(15, 23, 42, 0.08)';
        const textColor = isDark ? '#cbd5e1' : '#475569';
        const accentColor = isDark ? '#00f2fe' : '#0284c7';
        const accentGradientStart = isDark ? 'rgba(0, 242, 254, 0.25)' : 'rgba(2, 132, 199, 0.25)';
        const accentGradientEnd = 'rgba(0, 0, 0, 0)';

        // Sort data chronologically ascending for the chart graph
        const chartData = [...appState.rawData].sort((a, b) => new Date(a.date) - new Date(b.date));
        
        const labels = chartData.map(item => item.date);
        const closePrices = chartData.map(item => item.close);
        const volumes = chartData.map(item => item.volume);

        // Chart gradient fill
        const gradient = ctx.createLinearGradient(0, 0, 0, 360);
        gradient.addColorStop(0, accentGradientStart);
        gradient.addColorStop(1, accentGradientEnd);

        appState.chartInstance = new Chart(ctx, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [
                    {
                        label: 'Close Price (ZAR)',
                        data: closePrices,
                        borderColor: accentColor,
                        borderWidth: 2,
                        pointBackgroundColor: accentColor,
                        pointBorderColor: isDark ? '#050811' : '#ffffff',
                        pointHoverRadius: 6,
                        pointRadius: chartData.length > 100 ? 0 : 2, // Hide points for large datasets unless hovered
                        fill: true,
                        backgroundColor: gradient,
                        tension: 0.15,
                        yAxisID: 'y'
                    },
                    {
                        label: 'Volume',
                        type: 'bar',
                        data: volumes,
                        backgroundColor: isDark ? 'rgba(168, 85, 247, 0.12)' : 'rgba(124, 58, 237, 0.12)',
                        borderColor: isDark ? 'rgba(168, 85, 247, 0.25)' : 'rgba(124, 58, 237, 0.25)',
                        borderWidth: 1,
                        yAxisID: 'yVol',
                        barThickness: 'flex',
                        maxBarThickness: 15
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: {
                    mode: 'index',
                    intersect: false
                },
                plugins: {
                    legend: {
                        display: true,
                        position: 'top',
                        labels: {
                            color: textColor,
                            font: {
                                family: 'Outfit',
                                size: 12
                            }
                        }
                    },
                    tooltip: {
                        backgroundColor: isDark ? 'rgba(10, 16, 32, 0.95)' : 'rgba(255, 255, 255, 0.95)',
                        titleColor: isDark ? '#f8fafc' : '#0f172a',
                        bodyColor: isDark ? '#cbd5e1' : '#475569',
                        borderColor: isDark ? 'rgba(0, 242, 254, 0.2)' : 'rgba(2, 132, 199, 0.2)',
                        borderWidth: 1,
                        padding: 12,
                        titleFont: {
                            family: 'Outfit',
                            weight: 700
                        },
                        bodyFont: {
                            family: 'Outfit'
                        },
                        callbacks: {
                            label: function(context) {
                                const index = context.dataIndex;
                                const item = chartData[index];
                                if (context.datasetIndex === 0) {
                                    return [
                                        `Close: R${item.close.toFixed(2)}`,
                                        `Open: R${item.open.toFixed(2)}`,
                                        `High: R${item.high.toFixed(2)}`,
                                        `Low: R${item.low.toFixed(2)}`
                                    ];
                                } else {
                                    return `Volume: ${item.volume.toLocaleString('en-ZA')}`;
                                }
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        grid: {
                            color: gridColor
                        },
                        ticks: {
                            color: textColor,
                            font: {
                                family: 'Outfit',
                                size: 11
                            },
                            maxTicksLimit: 12
                        }
                    },
                    y: {
                        position: 'left',
                        grid: {
                            color: gridColor
                        },
                        ticks: {
                            color: textColor,
                            font: {
                                family: 'Outfit',
                                size: 11
                            },
                            callback: function(value) {
                                return 'R' + value;
                            }
                        },
                        title: {
                            display: true,
                            text: 'Share Price (ZAR)',
                            color: textColor,
                            font: {
                                family: 'Outfit',
                                size: 12,
                                weight: 600
                            }
                        }
                    },
                    yVol: {
                        position: 'right',
                        grid: {
                            drawOnChartArea: false // Avoid overlapping grid lines
                        },
                        ticks: {
                            color: textColor,
                            font: {
                                family: 'Outfit',
                                size: 11
                            },
                            callback: function(value) {
                                if (value >= 1e6) return (value / 1e6).toFixed(1) + 'M';
                                if (value >= 1e3) return (value / 1e3).toFixed(0) + 'K';
                                return value;
                            }
                        },
                        title: {
                            display: true,
                            text: 'Volume Traded',
                            color: textColor,
                            font: {
                                family: 'Outfit',
                                size: 12,
                                weight: 600
                            }
                        }
                    }
                }
            }
        });
    }

    // --- TABLE COMPONENT ---
    function renderTable() {
        let sorted = [...appState.filteredData];
        
        // Sorting logic
        const col = appState.sortColumn;
        const dir = appState.sortDirection === 'asc' ? 1 : -1;
        
        sorted.sort((a, b) => {
            if (col === 'date') {
                return (new Date(a.date) - new Date(b.date)) * dir;
            }
            return (a[col] - b[col]) * dir;
        });

        // Pagination setup
        const totalItems = sorted.length;
        const totalPages = Math.ceil(totalItems / appState.pageSize) || 1;
        
        // Clamp current page
        if (appState.currentPage > totalPages) appState.currentPage = totalPages;
        if (appState.currentPage < 1) appState.currentPage = 1;

        const startIndex = (appState.currentPage - 1) * appState.pageSize;
        const endIndex = Math.min(startIndex + appState.pageSize, totalItems);
        const pageData = sorted.slice(startIndex, endIndex);

        // Render Table Body
        tableBody.innerHTML = "";
        
        if (pageData.length === 0) {
            const tr = document.createElement("tr");
            tr.innerHTML = `<td colspan="6" style="text-align: center; padding: 32px; color: var(--text-muted);">No records match your search criteria.</td>`;
            tableBody.appendChild(tr);
        } else {
            pageData.forEach(item => {
                const tr = document.createElement("tr");
                tr.innerHTML = `
                    <td style="font-weight: 600; color: var(--text-primary);">${item.date}</td>
                    <td>${formatCurrency(item.open)}</td>
                    <td>${formatCurrency(item.high)}</td>
                    <td>${formatCurrency(item.low)}</td>
                    <td style="font-weight: 700; color: var(--accent);">${formatCurrency(item.close)}</td>
                    <td>${formatNumber(item.volume)}</td>
                `;
                tableBody.appendChild(tr);
            });
        }

        // Render Pagination Info & Buttons
        paginationInfo.textContent = totalItems > 0 
            ? `Showing ${startIndex + 1} to ${endIndex} of ${totalItems} entries` 
            : `Showing 0 to 0 of 0 entries`;

        renderPaginationControls(totalPages);
    }

    function renderPaginationControls(totalPages) {
        paginationControls.innerHTML = "";
        
        // Previous Button
        const prevBtn = document.createElement("button");
        prevBtn.className = "pagination-btn";
        prevBtn.disabled = appState.currentPage === 1;
        prevBtn.innerHTML = `<i data-lucide="chevron-left" style="width: 14px; height: 14px;"></i>`;
        prevBtn.addEventListener("click", () => {
            appState.currentPage--;
            renderTable();
        });
        paginationControls.appendChild(prevBtn);

        // Numeric Page Buttons (Smart range display: max 5 buttons)
        let startPage = Math.max(1, appState.currentPage - 2);
        let endPage = Math.min(totalPages, startPage + 4);
        if (endPage - startPage < 4) {
            startPage = Math.max(1, endPage - 4);
        }

        for (let i = startPage; i <= endPage; i++) {
            const pageBtn = document.createElement("button");
            pageBtn.className = `pagination-btn ${i === appState.currentPage ? 'active' : ''}`;
            pageBtn.textContent = i;
            pageBtn.addEventListener("click", () => {
                appState.currentPage = i;
                renderTable();
            });
            paginationControls.appendChild(pageBtn);
        }

        // Next Button
        const nextBtn = document.createElement("button");
        nextBtn.className = "pagination-btn";
        nextBtn.disabled = appState.currentPage === totalPages;
        nextBtn.innerHTML = `<i data-lucide="chevron-right" style="width: 14px; height: 14px;"></i>`;
        nextBtn.addEventListener("click", () => {
            appState.currentPage++;
            renderTable();
        });
        paginationControls.appendChild(nextBtn);

        if (window.lucide) window.lucide.createIcons();
    }

    // --- TABLE FILTERING AND SEARCHING ---
    tableSearch.addEventListener("input", () => {
        const query = tableSearch.value.trim().toLowerCase();
        
        if (!query) {
            appState.filteredData = [...appState.rawData];
        } else {
            appState.filteredData = appState.rawData.filter(item => {
                return (
                    item.date.includes(query) ||
                    item.open.toString().includes(query) ||
                    item.high.toString().includes(query) ||
                    item.low.toString().includes(query) ||
                    item.close.toString().includes(query) ||
                    item.volume.toString().includes(query)
                );
            });
        }
        
        appState.currentPage = 1;
        renderTable();
    });

    // --- TABLE COLUMN SORTING ---
    headers.forEach(header => {
        header.addEventListener("click", () => {
            const column = header.dataset.sort;
            
            if (appState.sortColumn === column) {
                appState.sortDirection = appState.sortDirection === 'asc' ? 'desc' : 'asc';
            } else {
                appState.sortColumn = column;
                appState.sortDirection = 'asc';
            }

            // Update sorted header indicators
            headers.forEach(h => {
                h.classList.remove('sorted-asc', 'sorted-desc');
            });
            header.classList.add(appState.sortDirection === 'asc' ? 'sorted-asc' : 'sorted-desc');

            renderTable();
        });
    });

    // --- EXPORT DATA AS CSV ---
    downloadCsvBtn.addEventListener("click", () => {
        const data = appState.filteredData;
        if (data.length === 0) return;

        // Build CSV Content
        let csvContent = "data:text/csv;charset=utf-8,";
        csvContent += "Date,Open,High,Low,Close,Volume\r\n";

        data.forEach(item => {
            csvContent += `${item.date},${item.open},${item.high},${item.low},${item.close},${item.volume}\r\n`;
        });

        // Trigger Download
        const encodedUri = encodeURI(csvContent);
        const link = document.createElement("a");
        link.setAttribute("href", encodedUri);
        link.setAttribute("download", `${appState.ticker}_daily_ohlcv.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    });

    // --- SYNCHRONIZE THEMING ---
    // Listens for theme changes to dynamically repaint the Chart
    window.themeToggleHook = function() {
        if (appState.rawData.length > 0) {
            renderChart();
        }
    };
});
