/**
 * tests/clientBookAndTfsa.test.js
 * Unit & scale tests for the Hybrid Two-Entry Pattern:
 *   - Client Book & Unlimited Portfolio Directory (search, filter, pin, pagination at 250+ scale)
 *   - Client-Level SARS TFSA Compliance Aggregation (R46k annual / R500k lifetime across multiple accounts)
 */

import assert from "node:assert/strict";
import {
    listClients,
    createClient,
    createClientPortfolio,
    updateClientExternalTfsa,
    togglePinPortfolioKey,
    recordRecentPortfolioKey,
    isPortfolioRenameable,
    renamePortfolioRecord,
    queryPortfolioBook,
    computeClientTfsaCompliance,
    validateClientTfsaContribution,
    resetClientBookForTesting
} from "../js/core/clientBookEngine.js";

let passed = 0;
let failed = 0;

function test(name, fn) {
    try {
        fn();
        console.log(`  ✓ [PASS] ${name}`);
        passed++;
    } catch (err) {
        failed++;
        console.error(`  ✗ [FAIL] ${name}\n     -> ${err.message}`);
    }
}

console.log("\n================================================================================");
console.log("  CLIENT BOOK & MULTI-CLIENT TFSA COMPLIANCE TEST SUITE");
console.log("================================================================================");

resetClientBookForTesting();

test("1. Default client book provides Self Household + multi-client advisor records", () => {
    const clients = listClients();
    assert.ok(clients.length >= 4);
    assert.ok(clients.some(c => c.isSelf));
    assert.ok(clients.some(c => c.refCode === "CL-101"));
});

test("2. Client-level TFSA aggregation rolls up multiple TFSA accounts + external contributions per taxpayer", () => {
    const comp = computeClientTfsaCompliance();
    const vdm = comp.clients.find(c => c.clientId === "client_vdm_101");
    assert.ok(vdm, "Expected J. van der Merwe client compliance row");
    // 31,500 (Global TFSA) + 5,500 (SA Dividend TFSA) + 12,000 (External) = R49,000 => R3,000 excess
    assert.equal(vdm.tfsaPortfolioCount, 2);
    assert.equal(vdm.fyInternalZar, 37000);
    assert.equal(vdm.fyExternalZar, 12000);
    assert.equal(vdm.fyTotalZar, 49000);
    assert.equal(vdm.fyExcessZar, 3000);
    assert.equal(vdm.sarsPenaltyExposureZar, 1200); // 40% of R3,000
    assert.equal(vdm.status, "breach");

    const naidoo = comp.clients.find(c => c.clientId === "client_naidoo_102");
    assert.equal(naidoo.fyTotalZar, 42500);
    assert.equal(naidoo.fyRemainingZar, 3500);
    assert.equal(naidoo.status, "near_cap");
});

test("3. Pre-trade combined TFSA cap validator blocks annual & lifetime breaches and allows compliant top-ups", () => {
    const comp = computeClientTfsaCompliance();
    // Naidoo has R3,500 FY headroom left -> R5,000 blocked, R3,000 allowed
    const blockedFy = validateClientTfsaContribution("client_naidoo_102", 5000, comp);
    assert.equal(blockedFy.allowed, false);
    assert.equal(blockedFy.excessZar, 1500);
    assert.equal(blockedFy.estimatedSarsPenaltyZar, 600);

    const okFy = validateClientTfsaContribution("client_naidoo_102", 3000, comp);
    assert.equal(okFy.allowed, true);
    assert.equal(okFy.remainingAfterFyZar, 500);

    // Mokoena has R478,000 lifetime used (R22,000 lifetime left, R26,000 FY left) -> R25,000 blocked by lifetime cap!
    const blockedLife = validateClientTfsaContribution("client_mokoena_103", 25000, comp);
    assert.equal(blockedLife.allowed, false);
    assert.equal(blockedLife.maxSafeAmountZar, 22000);
});

test("4. Unlimited portfolio book handles 250+ client portfolios with fast search, wrapper filter & pagination", () => {
    const syntheticClients = Array.from({ length: 80 }, (_, i) => ({
        clientId: `syn_c_${i}`,
        refCode: `ADV-${String(i + 1).padStart(3, "0")}`,
        name: `Client Advisor Account ${i + 1}`,
        riskProfile: "Balanced",
        externalTfsaFyZar: 0,
        externalTfsaLifetimeZar: 0
    }));
    const syntheticPortfolios = Array.from({ length: 250 }, (_, i) => ({
        portfolioId: `syn_p_${i}`,
        clientId: `syn_c_${i % 80}`,
        name: i % 3 === 0 ? `Global TFSA #${i + 1}` : `Discretionary Mandate #${i + 1}`,
        wrapper: i % 3 === 0 ? "tfsa" : "standard",
        allocations: { STX40: 50, SYG500: 50 },
        aumZar: 100000 + i * 5000,
        fyTfsaContributedZar: i % 3 === 0 ? 15000 : 0,
        lifetimeTfsaContributedZar: i % 3 === 0 ? 45000 : 0,
        driftPct: i % 10 === 0 ? 5.2 : 1.1
    }));

    const page1 = queryPortfolioBook({
        extraClients: syntheticClients,
        extraPortfolios: syntheticPortfolios,
        page: 1,
        pageSize: 25
    });
    assert.equal(page1.items.length, 25);
    assert.ok(page1.totalCount >= 250);
    assert.ok(page1.totalPages >= 10);

    const tfsaOnly = queryPortfolioBook({
        extraClients: syntheticClients,
        extraPortfolios: syntheticPortfolios,
        wrapper: "tfsa",
        pageSize: 100
    });
    assert.ok(tfsaOnly.items.every(r => r.wrapper === "tfsa"));

    const searchHit = queryPortfolioBook({
        extraClients: syntheticClients,
        extraPortfolios: syntheticPortfolios,
        search: "ADV-042"
    });
    assert.ok(searchHit.items.length >= 3);
    assert.ok(searchHit.items.every(r => r.clientRef === "ADV-042"));
});

test("5. Creating new clients, client TFSAs, external TFSA edits, pinning & recent tracking work cleanly", () => {
    const newClient = createClient({ name: "S. Dlamini", refCode: "CL-209", externalTfsaFyZar: 10000, externalTfsaLifetimeZar: 40000 });
    assert.equal(newClient.refCode, "CL-209");

    const newTfsa = createClientPortfolio({
        clientId: newClient.clientId,
        name: "Offshore MSCI World TFSA",
        wrapper: "tfsa",
        aumZar: 30000,
        fyTfsaContributedZar: 30000
    });
    assert.equal(newTfsa.wrapper, "tfsa");

    const comp = computeClientTfsaCompliance();
    const row = comp.clients.find(c => c.clientId === newClient.clientId);
    assert.equal(row.fyTotalZar, 40000);
    assert.equal(row.fyRemainingZar, 6000);
    assert.equal(row.status, "compliant");

    // Updating external FY TFSA to R14,000 triggers near_cap (R44k -> R2k left)
    updateClientExternalTfsa(newClient.clientId, { externalTfsaFyZar: 14000, externalTfsaLifetimeZar: 44000 });
    const comp2 = computeClientTfsaCompliance();
    const row2 = comp2.clients.find(c => c.clientId === newClient.clientId);
    assert.equal(row2.fyTotalZar, 44000);
    assert.equal(row2.status, "near_cap");

    const key = `clientbook:${newTfsa.portfolioId}`;
    const pinRes = togglePinPortfolioKey(key);
    assert.equal(pinRes.pinned, true);
    const recents = recordRecentPortfolioKey(key);
    assert.equal(recents[0], key);
});

test("6. Renaming a portfolio persists cleanly across Client Book and blocks built-in system models", () => {
    const p = createClientPortfolio({
        clientId: "client_self_001",
        name: "Temp Portfolio Name",
        wrapper: "standard",
        aumZar: 50000
    });
    const key = `clientbook:${p.portfolioId}`;
    assert.equal(isPortfolioRenameable(key), true);
    assert.equal(isPortfolioRenameable("model:growth"), false);
    assert.equal(isPortfolioRenameable("ledger"), false);

    const res = renamePortfolioRecord(key, "Core Offshore Retirement 2026");
    assert.equal(res.ok, true);
    assert.equal(res.oldName, "Temp Portfolio Name");
    assert.equal(res.name, "Core Offshore Retirement 2026");

    const found = queryPortfolioBook({ search: "Core Offshore Retirement 2026" });
    assert.equal(found.items.length, 1);
    assert.equal(found.items[0].id, p.portfolioId);
    assert.equal(found.items[0].name, "Core Offshore Retirement 2026");

    assert.throws(() => renamePortfolioRecord(key, "   "), /cannot be empty/i);
    assert.throws(() => renamePortfolioRecord("model:aggressive", "Hacked"), /cannot be renamed/i);
});

test("7. Newly created clients without portfolios yet (e.g. CL-105) appear in unassignedClients and match #CL-105 / 105 search", () => {
    resetClientBookForTesting();
    const c105 = createClient({ name: "K. Botha", refCode: "CL-105", riskProfile: "Growth" });
    assert.equal(c105.refCode, "CL-105");

    // Next auto-assigned client should be CL-106 (max existing CL + 1, no collisions)
    const cNext = createClient({ name: "L. Sithole" });
    assert.equal(cNext.refCode, "CL-106");

    // All-portfolios query surfaces CL-105 in unassignedClients
    const allRes = queryPortfolioBook({ pageSize: 60 });
    assert.ok(allRes.unassignedClients.some(c => c.refCode === "CL-105"), "CL-105 should be included in unassignedClients");
    assert.ok(allRes.summary.clientsWithoutPortfolios >= 2);

    // Searching by "105", "CL-105", or "#CL-105" finds CL-105
    for (const q of ["105", "CL-105", "#CL-105", "Botha"]) {
        const hit = queryPortfolioBook({ search: q, pageSize: 60 });
        assert.ok(
            hit.unassignedClients.some(c => c.refCode === "CL-105"),
            `Expected query "${q}" to return CL-105 in unassignedClients`
        );
    }
});

resetClientBookForTesting();

console.log("================================================================================");
console.log(`  CLIENT BOOK & MULTI-CLIENT TFSA SUITE: ${passed} PASSED, ${failed} FAILED`);
console.log("================================================================================");
if (failed > 0) process.exit(1);
