/**
 * js/workers/mpt.worker.js
 * Multi-Objective Institutional Portfolio Optimizer Worker
 * Supports Sharpe, Sortino, Calmar, CVaR 95%, Minimum Volatility, Risk Parity, and Maximum Diversification.
 */

self.onmessage = function(e) {
    const {
        meanReturns,
        covMatrix,
        rfVal = 0.075,
        simCount = 3000,
        n,
        initialHash,
        dailyReturns = [],
        objective = "sharpe",
        maxSingleAssetWeight = 1.0,
        enforceReg28 = false,
        assetMetas = []
    } = e.data;

    let bestScore = -Infinity;
    let msWeights = null;
    let msReturn = 0;
    let msVol = 0;
    let msSortino = 0;
    let msCalmar = 0;
    let msCvar = 0;

    let minVol = Infinity;
    let mvWeights = null;
    let mvReturn = 0;
    let mvVol = 0;
    let mvSortino = 0;
    let mvCalmar = 0;
    let mvCvar = 0;

    const simulations = [];
    const frontierPoints = [];

    // Individual asset volatilities for Diversification Ratio
    const individualVols = covMatrix.map((row, i) => Math.sqrt(Math.max(1e-10, row[i])));

    // Determine return series length
    const tLen = Array.isArray(dailyReturns) && dailyReturns.length > 0 && Array.isArray(dailyReturns[0])
        ? dailyReturns[0].length
        : 0;

    // Helper: apply weight capping
    function capWeights(w, maxCap) {
        if (maxCap >= 1.0 || maxCap < 1 / w.length) return w;
        let res = [...w];
        for (let iter = 0; iter < 10; iter++) {
            let excess = 0;
            let uncappedCount = 0;
            for (let i = 0; i < res.length; i++) {
                if (res[i] > maxCap) {
                    excess += (res[i] - maxCap);
                    res[i] = maxCap;
                } else {
                    uncappedCount++;
                }
            }
            if (excess <= 1e-6 || uncappedCount === 0) break;
            const redistribute = excess / uncappedCount;
            for (let i = 0; i < res.length; i++) {
                if (res[i] < maxCap) res[i] += redistribute;
            }
        }
        return res;
    }

    // Helper: check Reg 28
    function isReg28Compliant(w) {
        if (!assetMetas || assetMetas.length !== w.length) return true;
        let totalEq = 0, totalOff = 0, totalProp = 0;
        for (let i = 0; i < w.length; i++) {
            const meta = assetMetas[i] || {};
            const cls = (meta.assetClass || "");
            if (cls.includes("Equity")) totalEq += w[i];
            if (meta.isOffshore || cls.includes("Global")) totalOff += w[i];
            if (cls.includes("Property") || cls.includes("Real Estate")) totalProp += w[i];
        }
        return (totalEq <= 0.7501) && (totalOff <= 0.4501) && (totalProp <= 0.2501);
    }

    let hash = initialHash || 12345;
    function deterministicRng() {
        let x = Math.sin(hash++) * 10000;
        return x - Math.floor(x);
    }

    const sampleFactor = simCount >= 5000 ? 8 : 4;

    for (let sim = 0; sim < simCount; sim++) {
        let rawWeights = [];
        let sumWeights = 0;
        for (let i = 0; i < n; i++) {
            const w = deterministicRng();
            rawWeights.push(w);
            sumWeights += w;
        }
        let weights = rawWeights.map(w => w / sumWeights);

        if (maxSingleAssetWeight < 1.0) {
            weights = capWeights(weights, maxSingleAssetWeight);
        }

        const reg28Pass = isReg28Compliant(weights);
        if (enforceReg28 && !reg28Pass) {
            continue; // Skip non-compliant iterations when strictly enforced
        }

        let portDailyReturn = 0;
        for (let i = 0; i < n; i++) {
            portDailyReturn += weights[i] * meanReturns[i];
        }
        const portReturnAnnual = portDailyReturn * 250;

        let portVariance = 0;
        for (let i = 0; i < n; i++) {
            for (let j = 0; j < n; j++) {
                portVariance += weights[i] * weights[j] * covMatrix[i][j];
            }
        }
        const portVolDaily = Math.sqrt(Math.max(0, portVariance));
        const portVolAnnual = portVolDaily * Math.sqrt(250);

        // Compute simulated daily portfolio return series if available
        let downsideDevAnnual = portVolAnnual * 0.70; // heuristic baseline
        let maxDd = Math.max(0.01, portVolAnnual * 1.5);
        let cvar95 = portVolDaily * 1.645 * 1.25 * 100;

        if (tLen >= 10) {
            let portReturnsDaily = new Float64Array(tLen);
            for (let t = 0; t < tLen; t++) {
                let rDay = 0;
                for (let i = 0; i < n; i++) {
                    rDay += weights[i] * dailyReturns[i][t];
                }
                portReturnsDaily[t] = rDay;
            }

            // Downside deviation
            let sumUnder = 0;
            for (let t = 0; t < tLen; t++) {
                if (portReturnsDaily[t] < 0) sumUnder += Math.pow(portReturnsDaily[t], 2);
            }
            downsideDevAnnual = Math.sqrt(sumUnder / (tLen - 1)) * Math.sqrt(250);

            // Drawdown & Calmar
            let peak = 1.0;
            let current = 1.0;
            let peakDd = 0;
            for (let t = 0; t < tLen; t++) {
                current *= (1 + portReturnsDaily[t]);
                if (current > peak) peak = current;
                const dd = (current - peak) / peak;
                if (dd < peakDd) peakDd = dd;
            }
            maxDd = Math.max(0.01, Math.abs(peakDd));

            // CVaR 95%
            const sortedR = Array.from(portReturnsDaily).sort((a, b) => a - b);
            const cutoffIdx = Math.max(1, Math.floor(tLen * 0.05));
            let tailSum = 0;
            for (let t = 0; t < cutoffIdx; t++) tailSum += sortedR[t];
            cvar95 = Math.abs((tailSum / cutoffIdx) * 100);
        }

        const sharpe = portVolAnnual > 0.0001 ? (portReturnAnnual - rfVal) / portVolAnnual : -99;
        const sortino = downsideDevAnnual > 0.0001 ? (portReturnAnnual - rfVal) / downsideDevAnnual : -99;
        const calmar = maxDd > 0.0001 ? (portReturnAnnual / maxDd) : 0;

        // Diversification Ratio
        const weightedVolSum = weights.reduce((acc, w, i) => acc + w * individualVols[i], 0);
        const divRatio = portVolDaily > 0 ? (weightedVolSum / portVolDaily) : 1.0;

        // Risk parity penalty (variance of risk contributions)
        let riskParityScore = 0;
        if (objective === "risk_parity") {
            const targetRc = 1 / n;
            let rcSumDiff = 0;
            for (let i = 0; i < n; i++) {
                let sigmaWi = 0;
                for (let j = 0; j < n; j++) sigmaWi += covMatrix[i][j] * weights[j];
                const rc = portVolDaily > 0 ? (weights[i] * sigmaWi) / Math.pow(portVolDaily, 2) : 0;
                rcSumDiff += Math.pow(rc - targetRc, 2);
            }
            riskParityScore = -1 * rcSumDiff;
        }

        // Determine score based on objective
        let score = sharpe;
        if (objective === "sortino") score = sortino;
        else if (objective === "calmar") score = calmar;
        else if (objective === "cvar") score = -1 * cvar95;
        else if (objective === "min_vol") score = -1 * portVolAnnual;
        else if (objective === "risk_parity") score = riskParityScore;
        else if (objective === "max_div") score = divRatio;

        const xVal = parseFloat((portVolAnnual * 100).toFixed(2));
        const yVal = parseFloat((portReturnAnnual * 100).toFixed(2));

        const point = {
            x: xVal,
            y: yVal,
            weights: weights,
            sharpe: sharpe,
            sortino: sortino,
            calmar: calmar,
            cvar: cvar95
        };

        simulations.push(point);

        if (sim % sampleFactor === 0 && portVolAnnual > 0) {
            frontierPoints.push(point);
        }

        if (score > bestScore) {
            bestScore = score;
            msWeights = weights;
            msReturn = portReturnAnnual;
            msVol = portVolAnnual;
            msSortino = sortino;
            msCalmar = calmar;
            msCvar = cvar95;
        }

        if (portVolAnnual < minVol) {
            minVol = portVolAnnual;
            mvWeights = weights;
            mvReturn = portReturnAnnual;
            mvVol = portVolAnnual;
            mvSortino = sortino;
            mvCalmar = calmar;
            mvCvar = cvar95;
        }
    }

    const bestSharpe = msVol > 0.0001 ? (msReturn - rfVal) / msVol : 0;

    self.postMessage({
        frontierPoints,
        simulations,
        bestSharpe,
        msWeights: msWeights || Array(n).fill(1 / n),
        msReturn,
        msVol,
        msSortino,
        msCalmar,
        msCvar,
        minVol,
        mvWeights: mvWeights || Array(n).fill(1 / n),
        mvReturn,
        mvVol,
        mvSortino,
        mvCalmar,
        mvCvar,
        objective,
        msReg28Compliant: isReg28Compliant(msWeights || Array(n).fill(1 / n)),
        mvReg28Compliant: isReg28Compliant(mvWeights || Array(n).fill(1 / n))
    });
};
