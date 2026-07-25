/**
 * js/workers/mpt.worker.js
 * Background worker thread for MPT (Modern Portfolio Theory) calculations.
 * Executes Monte Carlo simulations over asset mean returns and covariance matrices.
 */

self.onmessage = function(e) {
    const { meanReturns, covMatrix, rfVal, simCount, n, initialHash } = e.data;

    let bestSharpe = -Infinity;
    let msWeights = null;
    let msReturn = 0;
    let msVol = 0;

    let minVol = Infinity;
    let mvWeights = null;
    let mvReturn = 0;
    let mvVol = 0;

    const simulations = [];
    const frontierPoints = [];

    // Setup the seed-based deterministic RNG
    let hash = initialHash;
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
        const weights = rawWeights.map(w => w / sumWeights);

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

        const sharpe = portVolAnnual > 0.0001 ? (portReturnAnnual - rfVal) / portVolAnnual : -99;

        const xVal = parseFloat((portVolAnnual * 100).toFixed(2));
        const yVal = parseFloat((portReturnAnnual * 100).toFixed(2));

        const point = {
            x: xVal,
            y: yVal,
            weights: weights,
            sharpe: sharpe
        };

        simulations.push(point);

        if (sim % sampleFactor === 0 && portVolAnnual > 0) {
            frontierPoints.push({ x: xVal, y: yVal, weights: weights, sharpe: sharpe });
        }

        if (sharpe > bestSharpe) {
            bestSharpe = sharpe;
            msWeights = weights;
            msReturn = portReturnAnnual;
            msVol = portVolAnnual;
        }

        if (portVolAnnual < minVol) {
            minVol = portVolAnnual;
            mvWeights = weights;
            mvReturn = portReturnAnnual;
            mvVol = portVolAnnual;
        }
    }

    // Return the completed calculation payload
    self.postMessage({
        frontierPoints,
        simulations,
        bestSharpe,
        msWeights,
        msReturn,
        msVol,
        minVol,
        mvWeights,
        mvReturn,
        mvVol
    });
};
