/**
 * js/quant/models/performance/winLoss.js
 * JSE ETF Intelligence Platform — Win/Loss Analytics Engine (Spec §4.7)
 *
 * Evaluates trade/period win rate, average gains versus losses,
 * profit factor, payoff ratio, and consecutive win/loss streaks.
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Calculates deterministic win/loss performance metrics
 * @param {Object} inputs
 * @param {number[]} inputs.returns - Array of periodic returns (e.g. daily, monthly)
 * @returns {Object} QuantResultStandard
 */
export function runWinLoss(inputs) {
    const { returns = [] } = inputs || {};
    if (!Array.isArray(returns) || returns.length < 5) {
        return createQuantResult({
            modelId: "perf.win_loss",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["At least 5 return observations are required for win/loss analysis"]
        });
    }

    let positiveCount = 0;
    let negativeCount = 0;
    let flatCount = 0;
    let sumGain = 0;
    let sumLoss = 0;

    let currentWinStreak = 0;
    let maxWinStreak = 0;
    let currentLossStreak = 0;
    let maxLossStreak = 0;

    for (const r of returns) {
        if (r > 0) {
            positiveCount++;
            sumGain += r;
            currentWinStreak++;
            maxWinStreak = Math.max(maxWinStreak, currentWinStreak);
            currentLossStreak = 0;
        } else if (r < 0) {
            negativeCount++;
            sumLoss += Math.abs(r);
            currentLossStreak++;
            maxLossStreak = Math.max(maxLossStreak, currentLossStreak);
            currentWinStreak = 0;
        } else {
            flatCount++;
            currentWinStreak = 0;
            currentLossStreak = 0;
        }
    }

    const total = returns.length;
    const winRate = total > 0 ? positiveCount / total : 0;
    const lossRate = total > 0 ? negativeCount / total : 0;
    const flatRate = total > 0 ? flatCount / total : 0;

    const averageGain = positiveCount > 0 ? sumGain / positiveCount : 0;
    const averageLoss = negativeCount > 0 ? sumLoss / negativeCount : 0;
    const gainLossRatio = averageLoss > 0 ? averageGain / averageLoss : (averageGain > 0 ? 99 : 1.0);
    const payoffRatio = (lossRate > 0 && averageLoss > 0) ? (winRate * averageGain) / (lossRate * averageLoss) : 1.0;
    const profitFactor = sumLoss > 0 ? sumGain / sumLoss : (sumGain > 0 ? 99 : 1.0);

    return createQuantResult({
        modelId: "perf.win_loss",
        inputs: { observations: total },
        outputs: {
            winRate,
            lossRate,
            flatRate,
            positivePeriods: positiveCount,
            negativePeriods: negativeCount,
            averageGain,
            averageLoss,
            gainLossRatio,
            payoffRatio,
            profitFactor,
            maxConsecutiveWins: maxWinStreak,
            maxConsecutiveLosses: maxLossStreak
        },
        metrics: {
            winPercentage: Number((winRate * 100).toFixed(1)),
            lossPercentage: Number((lossRate * 100).toFixed(1)),
            edgeRating: payoffRatio > 1.2 ? "FAVORABLE_EDGE" : payoffRatio >= 0.9 ? "NEUTRAL" : "UNFAVORABLE_EDGE"
        },
        methodology: "Calculates proportion of positive vs negative periods, average gain / loss magnitude, and expectancy payoff ratio.",
        assumptions: { flatTreatedAs: "neutral/break-even" }
    });
}
