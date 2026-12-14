/**
 * tests/enterpriseSecurity.test.js
 * Comprehensive automated verification for Prompt 15:
 * Enterprise Security & User Account Management (15 Requirements + 6 RBAC Roles).
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";

const requireCjs = createRequire(import.meta.url);
const sec = requireCjs("../server/lib/enterpriseSecurity.js");
const { handleSecurityRoutes } = requireCjs("../server/routes/security.js");
const { isAuthorizedApiKey } = requireCjs("../server/lib/auth.js");
const { buildSecurityHeaders, readJsonBody } = requireCjs("../server/lib/http.js");
const { handleWorkspaceRoutes } = requireCjs("../server/routes/workspace.js");

let passed = 0;
let failed = 0;

async function test(name, fn) {
    try {
        await fn();
        console.log(`  ✓ [PASS] ${name}`);
        passed++;
    } catch (err) {
        failed++;
        console.error(`  ✗ [FAIL] ${name}\n     -> ${err.message}`);
    }
}

function makeReq(method, url, headers = {}, bodyObj = null) {
    const req = new EventEmitter();
    req.method = method;
    req.url = url;
    req.headers = headers;
    req.socket = { remoteAddress: "127.0.0.1" };
    req.destroy = () => {};
    if (bodyObj !== null) {
        const raw = typeof bodyObj === "string" ? bodyObj : JSON.stringify(bodyObj);
        process.nextTick(() => {
            req.emit("data", Buffer.from(raw, "utf8"));
            req.emit("end");
        });
    } else if (method === "POST" || method === "DELETE") {
        process.nextTick(() => req.emit("end"));
    }
    return req;
}

function makeRes() {
    let resolveDone;
    const done = new Promise(r => { resolveDone = r; });
    const headers = {};
    return {
        statusCode: 0,
        headers,
        body: "",
        setHeader(k, v) { headers[k.toLowerCase()] = v; },
        writeHead(status, h = {}) {
            this.statusCode = status;
            Object.entries(h).forEach(([k, v]) => { headers[k.toLowerCase()] = v; });
        },
        end(chunk = "") {
            if (chunk) this.body += Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
            resolveDone(this);
        },
        json() { return JSON.parse(this.body || "{}"); },
        done
    };
}

console.log("\n================================================================================");
console.log("  PROMPT 15 — ENTERPRISE SECURITY & USER ACCOUNT MANAGEMENT TEST SUITE");
console.log("================================================================================");

sec.resetSecurityStoreForTesting();

// 1. Secure Registration & Email Verification
let userA = null;
let userB = null;
await test("1. Password policy rejects weak & denylisted passwords (including DefaultPassword123!)", () => {
    assert.equal(sec.validatePasswordStrength("short").valid, false);
    assert.equal(sec.validatePasswordStrength("DefaultPassword123!").valid, false);
    assert.equal(sec.validatePasswordStrength("alllowercase123!").valid, false);
    assert.equal(sec.validatePasswordStrength("JseSecure#2026!").valid, true);
});

await test("2. Registration issues email verification token and blocks login until verified", () => {
    const reg = sec.registerAccount({ email: "alice@jse-investor.co.za", password: "AliceStrong#2026!", firstName: "Alice" });
    assert.equal(reg.ok, true);
    assert.equal(reg.emailVerified, false);
    assert.equal(reg.role, sec.ROLES.FREE_INVESTOR);
    assert.ok(reg.devVerificationToken);
    userA = reg;

    const blockedLogin = sec.authenticatePasswordLogin({ email: "alice@jse-investor.co.za", password: "AliceStrong#2026!" });
    assert.equal(blockedLogin.ok, false);
    assert.equal(blockedLogin.status, 403);
    assert.equal(blockedLogin.code, "EMAIL_NOT_VERIFIED");

    const badVerify = sec.verifyEmailToken({ email: "alice@jse-investor.co.za", token: "wrong-token" });
    assert.equal(badVerify.ok, false);

    const okVerify = sec.verifyEmailToken({ email: "alice@jse-investor.co.za", token: reg.devVerificationToken });
    assert.equal(okVerify.ok, true);
    assert.equal(okVerify.emailVerified, true);
});

// 2. Password Recovery + Session Revocation
await test("3. Password recovery is enumeration-safe, updates password, and revokes all prior sessions", () => {
    const login1 = sec.authenticatePasswordLogin({ email: "alice@jse-investor.co.za", password: "AliceStrong#2026!" });
    assert.equal(login1.ok, true);
    assert.ok(login1.session.sessionId);

    // Unknown email returns same generic 200 response
    const unknownReset = sec.requestPasswordReset({ email: "nobody@example.com" });
    assert.equal(unknownReset.ok, true);
    assert.equal(unknownReset.devResetToken, undefined);

    const reqReset = sec.requestPasswordReset({ email: "alice@jse-investor.co.za" });
    assert.equal(reqReset.ok, true);
    assert.ok(reqReset.devResetToken);

    const confirmRes = sec.confirmPasswordReset({
        email: "alice@jse-investor.co.za",
        token: reqReset.devResetToken,
        newPassword: "AliceRotated#2027!"
    });
    assert.equal(confirmRes.ok, true);

    // Prior session must now be revoked
    const oldSessCheck = sec.validateSession(login1.session.sessionId);
    assert.equal(oldSessCheck.ok, false);

    // Old password rejected, new password works
    const oldPw = sec.authenticatePasswordLogin({ email: "alice@jse-investor.co.za", password: "AliceStrong#2026!" });
    assert.equal(oldPw.ok, false);
    const newPw = sec.authenticatePasswordLogin({ email: "alice@jse-investor.co.za", password: "AliceRotated#2027!" });
    assert.equal(newPw.ok, true);
});

// 3. Multi-Factor Authentication (RFC 6238 TOTP + Backup Codes)
await test("4. RFC 6238 TOTP MFA enrollment, verification, login enforcement, and single-use backup codes", () => {
    const enroll = sec.enrollMfa(userA.userId, "alice@jse-investor.co.za");
    assert.equal(enroll.ok, true);
    assert.ok(enroll.otpauthUri.startsWith("otpauth://totp/"));
    assert.equal(enroll.backupCodes.length, 8);

    // Invalid code rejected
    assert.equal(sec.verifyMfaCode(userA.userId, "000000", { activatePending: true }).ok, false);

    // Valid TOTP code activates MFA
    const validTotp = sec.generateTotpCode(enroll.secret);
    const act = sec.verifyMfaCode(userA.userId, validTotp, { activatePending: true });
    assert.equal(act.ok, true);
    assert.equal(act.enabled, true);

    // Login without TOTP is challenged with MFA_REQUIRED
    const challenge = sec.authenticatePasswordLogin({ email: "alice@jse-investor.co.za", password: "AliceRotated#2027!" });
    assert.equal(challenge.ok, false);
    assert.equal(challenge.mfaRequired, true);

    // Login with backup recovery code succeeds once, fails on replay
    const backupCode = enroll.backupCodes[0];
    const loginBackup = sec.authenticatePasswordLogin({ email: "alice@jse-investor.co.za", password: "AliceRotated#2027!", totpCode: backupCode });
    assert.equal(loginBackup.ok, true);
    assert.equal(loginBackup.session.mfaVerified, true);

    const replayBackup = sec.authenticatePasswordLogin({ email: "alice@jse-investor.co.za", password: "AliceRotated#2027!", totpCode: backupCode });
    assert.equal(replayBackup.ok, false);
});

// 4. 6-Role RBAC & Privilege Escalation Prevention
await test("5. All 6 required RBAC roles exist and non-admins cannot escalate privileges", () => {
    const roleValues = Object.values(sec.ROLES);
    ["guest", "free_investor", "pro_investor", "premium_investor", "institutional_user", "administrator"].forEach(r => {
        assert.ok(roleValues.includes(r), `Missing role ${r}`);
    });
    assert.equal(sec.hasPermission(sec.ROLES.GUEST, "portfolios:own:write"), false);
    assert.equal(sec.hasPermission(sec.ROLES.PRO_INVESTOR, "optimizer:run"), true);
    assert.equal(sec.hasPermission(sec.ROLES.PREMIUM_INVESTOR, "ai_committee:run"), true);
    assert.equal(sec.hasPermission(sec.ROLES.INSTITUTIONAL_USER, "api_v1:access"), true);
    assert.equal(sec.hasPermission(sec.ROLES.ADMINISTRATOR, "admin:backup:manage"), true);

    // Free Investor trying to promote self to Administrator is blocked (403)
    const esc = sec.assignUserRole({
        actorUserId: userA.userId,
        actorRole: sec.ROLES.FREE_INVESTOR,
        targetUserId: userA.userId,
        newRole: sec.ROLES.ADMINISTRATOR
    });
    assert.equal(esc.ok, false);
    assert.equal(esc.status, 403);

    // Administrator promoting userA to Pro Investor succeeds
    const promoted = sec.assignUserRole({
        actorUserId: "admin-root-id",
        actorRole: sec.ROLES.ADMINISTRATOR,
        targetUserId: userA.userId,
        newRole: sec.ROLES.PRO_INVESTOR
    });
    assert.equal(promoted.ok, true);
    assert.equal(sec.getUserRole(userA.userId), sec.ROLES.PRO_INVESTOR);
});

// 5. Strict User-Specific Isolation (Portfolios, Sessions, Preferences, Account Records)
await test("6. Cross-user access to portfolios, sessions, and workspace records is blocked with 403", async () => {
    const regB = sec.registerAccount({ email: "bob@jse-investor.co.za", password: "BobStrong#2026!", firstName: "Bob" });
    sec.verifyEmailToken({ email: "bob@jse-investor.co.za", token: regB.devVerificationToken });
    userB = regB;

    const bobLogin = sec.authenticatePasswordLogin({ email: "bob@jse-investor.co.za", password: "BobStrong#2026!" });
    assert.equal(bobLogin.ok, true);

    // Alice cannot access Bob's portfolio
    const own = sec.assertResourceOwnership({
        authenticatedUserId: userA.userId,
        actorRole: sec.ROLES.PRO_INVESTOR,
        resourceOwnerId: userB.userId,
        resourceType: "portfolio"
    });
    assert.equal(own.ok, false);
    assert.equal(own.status, 403);

    // Alice cannot revoke Bob's session
    const crossRevoke = sec.revokeSession(userA.userId, bobLogin.session.sessionId, { actorRole: sec.ROLES.PRO_INVESTOR });
    assert.equal(crossRevoke.ok, false);
    assert.equal(crossRevoke.status, 403);

    // Verified JWT for Alice requesting Bob's POPIA export is rejected with 403
    const mockSb = {
        auth: {
            getUser: async () => ({ data: { user: { id: userA.userId, email: "alice@jse-investor.co.za" } }, error: null })
        }
    };
    const res = makeRes();
    await handleWorkspaceRoutes(
        makeReq("GET", `/api/user/popia/export-data?user_id=${userB.userId}`, { authorization: "Bearer valid_alice_jwt" }),
        res,
        "/api/user/popia/export-data",
        { supabaseAdmin: mockSb }
    );
    await res.done;
    assert.equal(res.statusCode, 403);
});

// 6. Rate Limiting & Account Brute-Force Lockout
await test("7. Global rate limiter enforces 429 and repeated failed logins trigger 423 account lockout", () => {
    const fakeReq = { headers: {}, socket: { remoteAddress: "10.0.0.99" } };
    for (let i = 0; i < 3; i++) {
        assert.equal(sec.checkRateLimit(fakeReq, "auth", 3).allowed, true);
    }
    const throttled = sec.checkRateLimit(fakeReq, "auth", 3);
    assert.equal(throttled.allowed, false);
    assert.ok(throttled.retryAfterSec >= 1);

    // 5 failed logins lock Bob's account
    for (let i = 0; i < 5; i++) {
        sec.authenticatePasswordLogin({ email: "bob@jse-investor.co.za", password: "WrongPassword#999" });
    }
    const locked = sec.authenticatePasswordLogin({ email: "bob@jse-investor.co.za", password: "BobStrong#2026!" });
    assert.equal(locked.ok, false);
    assert.equal(locked.status, 423);
});

// 7. Encrypted Preferences & Server-Side Encrypted AI Provider Key Vault
await test("8. User preferences & AI provider keys are encrypted server-side (masked only, never exposed)", () => {
    const savedPrefs = sec.saveEncryptedUserPreferences(userA.userId, { theme: "light", experienceMode: "beginner", riskProfile: "Growth" });
    assert.equal(savedPrefs.encryption, "AES-256-GCM");
    const loadedPrefs = sec.getEncryptedUserPreferences(userA.userId);
    assert.equal(loadedPrefs.theme, "light");
    assert.equal(loadedPrefs.experienceMode, "beginner");

    const rawSecret = "AIzaSyD-TestSecretKeyValue1234567890";
    const storedKey = sec.saveAiProviderKey(userA.userId, "gemini", rawSecret, "Primary Research Key");
    assert.equal(storedKey.ok, true);
    assert.equal(storedKey.maskedKey, "••••••••••••7890");
    assert.ok(!JSON.stringify(storedKey).includes(rawSecret));

    const maskedList = sec.listAiProviderKeysMasked(userA.userId);
    assert.ok(!JSON.stringify(maskedList).includes(rawSecret));

    // Server-side resolver returns key ONLY for owner, never for Bob
    assert.equal(sec.resolveServerAiProviderKey(userA.userId, "gemini"), rawSecret);
    assert.notEqual(sec.resolveServerAiProviderKey(userB.userId, "gemini"), rawSecret);

    sec.revokeAiProviderKey(userA.userId, "gemini");
    assert.notEqual(sec.resolveServerAiProviderKey(userA.userId, "gemini"), rawSecret);
});

// 8. Hash-Chained Immutable Audit Trail
await test("9. Security audit trail maintains valid SHA-256 hash chain and redacts sensitive fields", () => {
    const evt = sec.appendAuditLog({
        actorUserId: userA.userId,
        actorRole: sec.ROLES.PRO_INVESTOR,
        action: "test_redaction",
        metadata: { password: "secret!", api_key: "AIza123456", note: "safe" }
    });
    assert.equal(evt.metadata.password, "[REDACTED]");
    assert.equal(evt.metadata.api_key, "[REDACTED]");
    assert.equal(evt.metadata.note, "safe");

    const integrity = sec.verifyAuditChainIntegrity();
    assert.equal(integrity.valid, true);
    assert.ok(integrity.totalEntries >= 10);
});

// 9. OWASP Headers, Prototype Pollution Protection & Production Key Gating
await test("10. OWASP HTTP security headers, prototype pollution stripping, and prod demo-key gating work", async () => {
    const hdrs = buildSecurityHeaders({ headers: { origin: "http://localhost:8080" } });
    assert.equal(hdrs["X-Content-Type-Options"], "nosniff");
    assert.equal(hdrs["X-Frame-Options"], "DENY");
    assert.equal(hdrs["Referrer-Policy"], "strict-origin-when-cross-origin");
    assert.ok(hdrs["Strict-Transport-Security"].includes("max-age="));

    const parsed = await readJsonBody(makeReq("POST", "/test", {}, '{"safe":1,"__proto__":{"polluted":true},"constructor":{"bad":1}}'));
    assert.equal(parsed.safe, 1);
    assert.equal(Object.prototype.hasOwnProperty.call(parsed, "__proto__"), false);
    assert.equal(({}).polluted, undefined);

    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    assert.equal(isAuthorizedApiKey({ headers: { "x-api-key": "jse_live_demo" } }), false);
    process.env.NODE_ENV = prevEnv;
});

// 10. Personal Data Export, Account Deletion & Encrypted Backup / DR Restore
await test("11. Personal data export, account deletion, and Admin-only Backup/DR verify & restore work", () => {
    const archive = sec.exportSecurityUserArchive(userA.userId, "alice@jse-investor.co.za");
    assert.equal(archive.profile.email, "alice@jse-investor.co.za");
    assert.ok(Array.isArray(archive.securityAuditLogs));
    assert.equal(archive.mfaStatus.enabled, true);
    assert.ok(!JSON.stringify(archive).includes("secretEnc"));

    // Non-admin blocked from creating backups
    const deniedBkp = sec.createEncryptedBackupSnapshot({ actorUserId: userA.userId, actorRole: sec.ROLES.PRO_INVESTOR });
    assert.equal(deniedBkp.ok, false);
    assert.equal(deniedBkp.status, 403);

    // Admin creates encrypted backup & verifies SHA-256 integrity
    const bkp = sec.createEncryptedBackupSnapshot({ actorUserId: "admin-1", actorRole: sec.ROLES.ADMINISTRATOR, label: "dr-drill" });
    assert.equal(bkp.ok, true);
    assert.ok(bkp.snapshot.checksumSha256.length === 64);

    const verified = sec.verifyBackupSnapshot({ actorUserId: "admin-1", actorRole: sec.ROLES.ADMINISTRATOR, snapshotId: bkp.snapshot.snapshotId });
    assert.equal(verified.ok, true);
    assert.equal(verified.checksumValid, true);

    // Delete account requires confirm: true
    assert.equal(sec.purgeSecurityUserAccount(userA.userId, { confirm: false }).ok, false);
    assert.equal(sec.purgeSecurityUserAccount(userA.userId, { confirm: true }).ok, true);

    // Admin restores backup snapshot and recovers Alice's MFA record
    const restored = sec.restoreBackupSnapshot({ actorUserId: "admin-1", actorRole: sec.ROLES.ADMINISTRATOR, snapshotId: bkp.snapshot.snapshotId });
    assert.equal(restored.ok, true);
    assert.equal(sec.getMfaStatus(userA.userId).enabled, true);
});

// 11. HTTP Route Integration (/api/security/roles & /api/security/overview)
await test("12. /api/security/roles & /api/security/overview return RBAC matrix with OWASP headers", async () => {
    const res = makeRes();
    const handled = await handleSecurityRoutes(makeReq("GET", "/api/security/roles"), res, "/api/security/roles", {});
    assert.equal(handled, true);
    await res.done;
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers["x-frame-options"], "DENY");
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    const json = res.json();
    assert.equal(json.availableRoles.length, 6);
});

// 12. Static Repository Credential Hygiene Verification
await test("13. Zero hardcoded service_role JWT, zero client localStorage AI keys, zero URL autologin backdoor, and RLS migration present", () => {
    const vaultSrc = fs.readFileSync(path.resolve("server/lib/vaultCrypto.js"), "utf8");
    assert.ok(!vaultSrc.includes("service_role"), "vaultCrypto.js must not contain hardcoded service_role JWT");

    const authJsSrc = fs.readFileSync(path.resolve("js/modules/auth.js"), "utf8");
    assert.ok(!authJsSrc.includes("DefaultPassword123!"), "auth.js must not contain hardcoded DefaultPassword123!");
    assert.ok(!authJsSrc.includes("forcedAutoLoginEmail"), "auth.js must not allow URL-driven autologin");

    for (const rel of ["js/modules/sens.js", "js/modules/backtester.js", "js/modules/optimizer.js", "js/modules/registry.js"]) {
        const src = fs.readFileSync(path.resolve(rel), "utf8");
        assert.ok(!src.includes('localStorage.setItem("gemini_api_key"'), `${rel} must not write gemini_api_key to localStorage`);
        assert.ok(!src.includes('X-Gemini-Api-Key'), `${rel} must not send X-Gemini-Api-Key header`);
    }

    const rlsSql = fs.readFileSync(path.resolve("supabase_enterprise_security_migration.sql"), "utf8");
    assert.ok(rlsSql.includes("institutional_user"));
    assert.ok(rlsSql.includes("ENABLE ROW LEVEL SECURITY"));
    assert.ok(rlsSql.includes("Public read-only catalog access"));
});

// Cleanup test artifact store
sec.resetSecurityStoreForTesting();

console.log("================================================================================");
console.log(`  PROMPT 15 SECURITY SUITE RESULT: ${passed} PASSED, ${failed} FAILED`);
console.log("================================================================================");
if (failed > 0) process.exit(1);
