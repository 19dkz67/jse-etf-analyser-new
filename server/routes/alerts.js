/**
 * server/routes/alerts.js
 * Multi-Channel Notification Delivery Router & Encrypted Vault for JSE ETF Alerts.
 *
 * Endpoints:
 *   GET  /api/alerts/notifications/config               — Read channel config & masked secret hints
 *   PUT  /api/alerts/notifications/config               — Encrypt & save Telegram/SMTP/Webhook settings
 *   POST /api/alerts/notifications/telegram/detect-chat — Auto-detect Telegram Chat IDs via Bot getUpdates
 *   POST /api/alerts/notifications/test                 — Send live test message (telegram | email | webhook | all)
 *   POST /api/alerts/notifications/dispatch             — Dispatch alert events or 24H ETF alert digest
 *   GET  /api/alerts/notifications/logs                 — Persistent delivery audit log
 *
 * Uses server/lib/vaultCrypto.js (AES-256-GCM) and Node built-in net/tls/crypto/fetch.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const net = require('net');
const tls = require('tls');

const { sendJson, readJsonBody } = require('../lib/http');
const { encryptString, decryptString } = require('../lib/vaultCrypto');

const SEVERITY_RANK = { info: 1, medium: 2, high: 3, critical: 4 };
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const AAD_NS = 'jse-etf-alerts-notif-vault:v1';

let _memFallbackStore = null;

function getStorePath(rootDir) {
    return path.join(rootDir || path.resolve(__dirname, '../..'), '.alerts-notifications.json');
}

function defaultStore() {
    return {
        config: {
            telegram_enabled: false,
            telegram_chat_id: '',
            email_enabled: false,
            smtp_host: '',
            smtp_port: 587,
            smtp_use_tls: true,
            smtp_username: '',
            smtp_from_email: '',
            email_recipients: '',
            webhook_enabled: false,
            webhook_url: '',
            min_severity: 'Medium',
            send_alerts: true,
            send_daily_digest: true,
            updated_at: null
        },
        secrets: {
            telegram_bot_token: null,
            smtp_password: null,
            webhook_secret: null
        },
        logs: []
    };
}

function loadStore(rootDir) {
    const filePath = getStorePath(rootDir);
    try {
        if (fs.existsSync(filePath)) {
            const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
            const def = defaultStore();
            return {
                config: { ...def.config, ...(parsed.config || {}) },
                secrets: { ...def.secrets, ...(parsed.secrets || {}) },
                logs: Array.isArray(parsed.logs) ? parsed.logs.slice(0, 200) : []
            };
        }
    } catch (e) {
        console.warn('[alerts-route] Store read notice:', e.message);
    }
    if (_memFallbackStore) return _memFallbackStore;
    return defaultStore();
}

function saveStore(rootDir, store) {
    store.logs = (store.logs || []).slice(0, 200);
    _memFallbackStore = store;
    const filePath = getStorePath(rootDir);
    try {
        fs.writeFileSync(filePath, JSON.stringify(store, null, 2), { mode: 0o600 });
    } catch (e) {
        // Read-only serverless filesystem fallback keeps in-memory store
        console.warn('[alerts-route] Store write fallback (in-memory):', e.message);
    }
}

function packSecret(plaintext, keyName) {
    const raw = String(plaintext || '').trim();
    if (!raw) return null;
    const hint = raw.length > 6 ? `${raw.slice(0, 3)}••••${raw.slice(-4)}` : '••••••';
    return {
        enc: encryptString(raw, `${AAD_NS}:${keyName}`),
        hint
    };
}

function unpackSecret(blob, keyName) {
    if (!blob || !blob.enc) return null;
    try {
        return decryptString(blob.enc, `${AAD_NS}:${keyName}`);
    } catch (e) {
        console.warn(`[alerts-route] Failed to decrypt ${keyName}:`, e.message);
        return null;
    }
}

function parseEmailList(raw) {
    if (!raw) return [];
    return String(raw)
        .split(/[,;\n]+/)
        .map(s => s.trim())
        .filter(s => s && EMAIL_RE.test(s));
}

function escapeHtml(s) {
    return String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function severityMeetsMinimum(eventSeverity, minSeverity) {
    const evRank = SEVERITY_RANK[String(eventSeverity || 'Medium').toLowerCase()] || 2;
    const minRank = SEVERITY_RANK[String(minSeverity || 'Medium').toLowerCase()] || 2;
    return evRank >= minRank;
}

function getConfigStatus(rootDir) {
    const store = loadStore(rootDir);
    const cfg = store.config;
    const sec = store.secrets;

    const envTgTok = !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_BOT_TOKEN.trim());
    const envSmtpPw = !!(process.env.SMTP_PASSWORD && process.env.SMTP_PASSWORD.trim());
    const envWhSec = !!(process.env.ALERT_WEBHOOK_SECRET && process.env.ALERT_WEBHOOK_SECRET.trim());

    return {
        telegram_enabled: Boolean(cfg.telegram_enabled),
        telegram_chat_id: cfg.telegram_chat_id || '',
        telegram_chat_id_effective: cfg.telegram_chat_id || process.env.TELEGRAM_CHAT_ID || '',
        telegram_token_configured: Boolean(sec.telegram_bot_token) || envTgTok,
        telegram_token_source: sec.telegram_bot_token ? 'server_vault' : (envTgTok ? 'server_env' : 'unconfigured'),
        telegram_token_hint: sec.telegram_bot_token ? sec.telegram_bot_token.hint : (envTgTok ? 'ENV_VAR' : null),

        email_enabled: Boolean(cfg.email_enabled),
        smtp_host: cfg.smtp_host || process.env.SMTP_HOST || '',
        smtp_port: Number(cfg.smtp_port || process.env.SMTP_PORT || 587),
        smtp_use_tls: cfg.smtp_host ? Boolean(cfg.smtp_use_tls) : (String(process.env.SMTP_USE_TLS || 'true').toLowerCase() !== 'false'),
        smtp_username: cfg.smtp_username || process.env.SMTP_USERNAME || '',
        smtp_from_email: cfg.smtp_from_email || process.env.SMTP_FROM_EMAIL || '',
        email_recipients: cfg.email_recipients || '',
        email_recipients_effective: cfg.email_recipients || process.env.SMTP_TO_EMAILS || '',
        smtp_password_configured: Boolean(sec.smtp_password) || envSmtpPw,
        smtp_password_source: sec.smtp_password ? 'server_vault' : (envSmtpPw ? 'server_env' : 'unconfigured'),
        smtp_password_hint: sec.smtp_password ? sec.smtp_password.hint : (envSmtpPw ? 'ENV_VAR' : null),

        webhook_enabled: Boolean(cfg.webhook_enabled),
        webhook_url: cfg.webhook_url || process.env.ALERT_WEBHOOK_URL || '',
        webhook_secret_configured: Boolean(sec.webhook_secret) || envWhSec,
        webhook_secret_hint: sec.webhook_secret ? sec.webhook_secret.hint : (envWhSec ? 'ENV_VAR' : null),

        min_severity: cfg.min_severity || 'Medium',
        send_alerts: Boolean(cfg.send_alerts),
        send_daily_digest: Boolean(cfg.send_daily_digest),
        updated_at: cfg.updated_at
    };
}

function updateConfig(rootDir, payload = {}) {
    const store = loadStore(rootDir);
    const cfg = store.config;
    const sec = store.secrets;

    if ('telegram_enabled' in payload) cfg.telegram_enabled = Boolean(payload.telegram_enabled);
    if ('telegram_chat_id' in payload && payload.telegram_chat_id !== undefined) {
        cfg.telegram_chat_id = String(payload.telegram_chat_id || '').trim();
    }
    if (payload.clear_telegram_token) {
        sec.telegram_bot_token = null;
    } else if (payload.telegram_bot_token && String(payload.telegram_bot_token).trim()) {
        sec.telegram_bot_token = packSecret(payload.telegram_bot_token, 'telegram_bot_token');
    }

    if ('email_enabled' in payload) cfg.email_enabled = Boolean(payload.email_enabled);
    if ('smtp_host' in payload && payload.smtp_host !== undefined) cfg.smtp_host = String(payload.smtp_host || '').trim();
    if ('smtp_port' in payload && payload.smtp_port !== undefined) {
        const p = parseInt(payload.smtp_port, 10);
        if (isNaN(p) || p < 1 || p > 65535) throw new Error('SMTP port must be between 1 and 65535.');
        cfg.smtp_port = p;
    }
    if ('smtp_use_tls' in payload) cfg.smtp_use_tls = Boolean(payload.smtp_use_tls);
    if ('smtp_username' in payload && payload.smtp_username !== undefined) cfg.smtp_username = String(payload.smtp_username || '').trim();
    if ('smtp_from_email' in payload && payload.smtp_from_email !== undefined) {
        const fromVal = String(payload.smtp_from_email || '').trim();
        if (fromVal && !EMAIL_RE.test(fromVal)) throw new Error('From Email format is invalid.');
        cfg.smtp_from_email = fromVal;
    }
    if ('email_recipients' in payload && payload.email_recipients !== undefined) {
        const raw = String(payload.email_recipients || '').trim();
        if (raw) {
            const valid = parseEmailList(raw);
            if (valid.length === 0) throw new Error('Please enter valid comma-separated recipient email address(es).');
            cfg.email_recipients = valid.join(', ');
        } else {
            cfg.email_recipients = '';
        }
    }
    if (payload.clear_smtp_password) {
        sec.smtp_password = null;
    } else if (payload.smtp_password && String(payload.smtp_password).trim()) {
        sec.smtp_password = packSecret(payload.smtp_password, 'smtp_password');
    }

    if ('webhook_enabled' in payload) cfg.webhook_enabled = Boolean(payload.webhook_enabled);
    if ('webhook_url' in payload && payload.webhook_url !== undefined) {
        const u = String(payload.webhook_url || '').trim();
        if (u && !/^https?:\/\/.+/i.test(u)) throw new Error('Webhook URL must start with http:// or https://');
        cfg.webhook_url = u;
    }
    if (payload.clear_webhook_secret) {
        sec.webhook_secret = null;
    } else if (payload.webhook_secret && String(payload.webhook_secret).trim()) {
        sec.webhook_secret = packSecret(payload.webhook_secret, 'webhook_secret');
    }

    if ('min_severity' in payload && payload.min_severity) {
        const lower = String(payload.min_severity).trim().toLowerCase();
        if (!SEVERITY_RANK[lower]) throw new Error('min_severity must be Info, Medium, High, or Critical.');
        cfg.min_severity = lower.charAt(0).toUpperCase() + lower.slice(1);
    }
    if ('send_alerts' in payload) cfg.send_alerts = Boolean(payload.send_alerts);
    if ('send_daily_digest' in payload) cfg.send_daily_digest = Boolean(payload.send_daily_digest);

    cfg.updated_at = new Date().toISOString();
    saveStore(rootDir, store);
    return getConfigStatus(rootDir);
}

function appendLog(store, entry) {
    store.logs.unshift({
        id: `dlv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toISOString(),
        ...entry
    });
    store.logs = store.logs.slice(0, 200);
}

async function detectTelegramChats(rootDir, { botToken } = {}) {
    const store = loadStore(rootDir);
    const creds = resolveCredentials(store);
    const token = String(botToken || '').trim() || creds.telegram.token;
    if (!token) {
        throw new Error('Paste your Bot Token from @BotFather first (looks like 123456789:ABCdef...).');
    }
    if (!/^\d+:[A-Za-z0-9_-]{15,}$/.test(token)) {
        throw new Error('That does not look like a valid Telegram Bot Token. It should look like 123456789:ABCdefGHI...');
    }

    const [meRes, updRes] = await Promise.all([
        fetch(`https://api.telegram.org/bot${token}/getMe`, { signal: AbortSignal.timeout(10000) }),
        fetch(`https://api.telegram.org/bot${token}/getUpdates?limit=30`, { signal: AbortSignal.timeout(10000) })
    ]);
    const meData = await meRes.json().catch(() => ({}));
    if (!meRes.ok || !meData.ok) {
        throw new Error(`Telegram rejected the Bot Token (${meData.description || `HTTP ${meRes.status}`}). Double-check the token copied from @BotFather.`);
    }
    const updData = await updRes.json().catch(() => ({}));
    if (!updRes.ok || !updData.ok) {
        throw new Error(`Could not read recent bot messages (${updData.description || `HTTP ${updRes.status}`}).`);
    }

    const botInfo = {
        id: meData.result?.id || null,
        username: meData.result?.username || '',
        first_name: meData.result?.first_name || 'Your Bot'
    };

    const chatMap = new Map();
    const updates = Array.isArray(updData.result) ? updData.result : [];
    for (const u of updates) {
        const msg = u.message || u.edited_message || u.channel_post || u.edited_channel_post || u.my_chat_member;
        const chat = msg?.chat || u.callback_query?.message?.chat;
        if (!chat || chat.id === undefined || chat.id === null) continue;
        const idStr = String(chat.id);
        const label = chat.title
            || [chat.first_name, chat.last_name].filter(Boolean).join(' ')
            || (chat.username ? `@${chat.username}` : `Chat ${idStr}`);
        chatMap.set(idStr, {
            chat_id: idStr,
            type: chat.type || 'private',
            label,
            username: chat.username ? `@${chat.username}` : ''
        });
    }

    const chats = Array.from(chatMap.values());
    return {
        ok: true,
        bot: botInfo,
        chats,
        message: chats.length > 0
            ? `Found ${chats.length} Telegram chat(s) for @${botInfo.username || botInfo.first_name}.`
            : `Bot @${botInfo.username || botInfo.first_name} is valid, but no recent messages were found yet. Open @${botInfo.username || 'your bot'} in Telegram, tap Start (or send "Hi"), then click Auto-Find again.`
    };
}

// ─── Transports: Telegram, SMTP Email, Webhook ────────────────────────────────
async function sendTelegram(botToken, chatId, htmlText) {
    if (!botToken) throw new Error('Telegram Bot Token is not configured.');
    if (!chatId) throw new Error('Telegram Chat ID is not configured.');
    const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            chat_id: chatId,
            text: String(htmlText).slice(0, 4000),
            parse_mode: 'HTML',
            disable_web_page_preview: true
        }),
        signal: AbortSignal.timeout(10000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
        throw new Error(`Telegram API error: ${data.description || `HTTP ${res.status}`}`);
    }
    return { ok: true, message_id: data.result?.message_id };
}

function sendSmtpEmail(smtpCfg, subject, textBody) {
    return new Promise((resolve, reject) => {
        const { host, port, useTls, username, password, fromEmail, recipients } = smtpCfg;
        if (!host) return reject(new Error('SMTP host is not configured.'));
        if (!recipients || recipients.length === 0) return reject(new Error('No valid email recipients configured.'));
        const sender = fromEmail || username;
        if (!sender) return reject(new Error('SMTP From Email or Username is required.'));

        const isImplicitTls = Number(port) === 465;
        let socket = isImplicitTls
            ? tls.connect({ host, port: Number(port), servername: host, rejectUnauthorized: true })
            : net.createConnection({ host, port: Number(port) });

        let buffer = '';
        let step = 0;
        let finished = false;
        let rcptIndex = 0;

        const done = (err, val) => {
            if (finished) return;
            finished = true;
            try { socket.destroy(); } catch {}
            if (err) reject(err);
            else resolve(val);
        };

        socket.setTimeout(12000, () => done(new Error('SMTP connection timed out.')));
        const writeLine = (line) => socket.write(line + '\r\n');

        const bindSocketHandlers = (sock) => {
            sock.on('error', (err) => done(new Error(`SMTP error: ${err.message}`)));
            sock.on('data', (chunk) => {
                buffer += chunk.toString('utf8');
                const lines = buffer.split('\r\n');
                buffer = lines.pop() || '';
                for (const line of lines) {
                    if (!line || line.length < 3) continue;
                    if (line.charAt(3) === '-') continue;
                    const code = parseInt(line.slice(0, 3), 10);
                    handleResponse(code, line);
                }
            });
        };

        const startAuthOrMail = () => {
            if (username && password) {
                step = 4;
                writeLine('AUTH LOGIN');
            } else {
                step = 7;
                writeLine(`MAIL FROM:<${sender}>`);
            }
        };

        const handleResponse = (code, line) => {
            if (code >= 400) return done(new Error(`SMTP rejected (${code}): ${line}`));
            try {
                if (step === 0 && code === 220) {
                    step = 1;
                    writeLine('EHLO jse-etf-analyzer.local');
                } else if (step === 1 && code === 250) {
                    if (!isImplicitTls && useTls) {
                        step = 2;
                        writeLine('STARTTLS');
                    } else {
                        step = 3;
                        startAuthOrMail();
                    }
                } else if (step === 2 && code === 220) {
                    const plainSock = socket;
                    socket = tls.connect({ socket: plainSock, servername: host, rejectUnauthorized: true }, () => {
                        step = 3;
                        writeLine('EHLO jse-etf-analyzer.local');
                    });
                    socket.setTimeout(12000, () => done(new Error('SMTP TLS handshake timed out.')));
                    bindSocketHandlers(socket);
                } else if (step === 3 && code === 250) {
                    startAuthOrMail();
                } else if (step === 4 && code === 334) {
                    step = 5;
                    writeLine(Buffer.from(username || '').toString('base64'));
                } else if (step === 5 && code === 334) {
                    step = 6;
                    writeLine(Buffer.from(password || '').toString('base64'));
                } else if (step === 6 && code === 235) {
                    step = 7;
                    writeLine(`MAIL FROM:<${sender}>`);
                } else if (step === 7 && code === 250) {
                    step = 8;
                    rcptIndex = 0;
                    writeLine(`RCPT TO:<${recipients[rcptIndex]}>`);
                } else if (step === 8 && (code === 250 || code === 251)) {
                    rcptIndex += 1;
                    if (rcptIndex < recipients.length) writeLine(`RCPT TO:<${recipients[rcptIndex]}>`);
                    else { step = 9; writeLine('DATA'); }
                } else if (step === 9 && code === 354) {
                    step = 10;
                    const msgId = `<etf-alert-${Date.now()}@jse-etf-analyzer.local>`;
                    const safeBody = String(textBody).replace(/\r?\n\./g, '\r\n..').replace(/\r?\n/g, '\r\n');
                    writeLine([
                        `From: JSE ETF Analyzer <${sender}>`,
                        `To: ${recipients.join(', ')}`,
                        `Subject: ${subject}`,
                        `Date: ${new Date().toUTCString()}`,
                        `Message-ID: ${msgId}`,
                        'MIME-Version: 1.0',
                        'Content-Type: text/plain; charset=UTF-8',
                        '',
                        safeBody,
                        '.'
                    ].join('\r\n'));
                } else if (step === 10 && code === 250) {
                    step = 11;
                    writeLine('QUIT');
                    done(null, { ok: true, recipients });
                }
            } catch (err) {
                done(err);
            }
        };

        bindSocketHandlers(socket);
    });
}

async function sendWebhook(webhookUrl, webhookSecret, payloadObj) {
    if (!webhookUrl) throw new Error('Webhook URL is not configured.');
    const body = JSON.stringify(payloadObj);
    const headers = {
        'Content-Type': 'application/json',
        'User-Agent': 'JSE-ETF-Analyzer-Alerts/1.0'
    };
    if (webhookSecret) {
        const sig = crypto.createHmac('sha256', webhookSecret).update(body).digest('hex');
        headers['X-ETF-Alert-Signature'] = `sha256=${sig}`;
    }
    const res = await fetch(webhookUrl, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(10000)
    });
    if (!res.ok) {
        const errTxt = await res.text().catch(() => '');
        throw new Error(`Webhook HTTP ${res.status}: ${errTxt.slice(0, 160)}`);
    }
    return { ok: true, status: res.status };
}

function resolveCredentials(store) {
    const cfg = store.config;
    const sec = store.secrets;
    return {
        telegram: {
            enabled: Boolean(cfg.telegram_enabled),
            token: unpackSecret(sec.telegram_bot_token, 'telegram_bot_token') || process.env.TELEGRAM_BOT_TOKEN || null,
            chatId: cfg.telegram_chat_id || process.env.TELEGRAM_CHAT_ID || null
        },
        email: {
            enabled: Boolean(cfg.email_enabled),
            host: cfg.smtp_host || process.env.SMTP_HOST || null,
            port: Number(cfg.smtp_port || process.env.SMTP_PORT || 587),
            useTls: cfg.smtp_host ? Boolean(cfg.smtp_use_tls) : (String(process.env.SMTP_USE_TLS || 'true').toLowerCase() !== 'false'),
            username: cfg.smtp_username || process.env.SMTP_USERNAME || null,
            password: unpackSecret(sec.smtp_password, 'smtp_password') || process.env.SMTP_PASSWORD || null,
            fromEmail: cfg.smtp_from_email || process.env.SMTP_FROM_EMAIL || cfg.smtp_username || process.env.SMTP_USERNAME || null,
            recipients: parseEmailList(cfg.email_recipients || process.env.SMTP_TO_EMAILS || '')
        },
        webhook: {
            enabled: Boolean(cfg.webhook_enabled),
            url: cfg.webhook_url || process.env.ALERT_WEBHOOK_URL || null,
            secret: unpackSecret(sec.webhook_secret, 'webhook_secret') || process.env.ALERT_WEBHOOK_SECRET || null
        }
    };
}

async function sendTestNotification(rootDir, channel = 'all') {
    const store = loadStore(rootDir);
    const creds = resolveCredentials(store);
    const ch = String(channel || 'all').toLowerCase();
    const targets = ch === 'all' ? ['telegram', 'email', 'webhook'] : [ch];

    const results = [];
    let sent = 0;
    let failed = 0;
    const nowStr = new Date().toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg' });
    const tgHtml = `<b>🔔 JSE ETF Analyzer — Test Alert</b>\nChannel verified successfully.\n<i>${escapeHtml(nowStr)} SAST</i>\n\nAll 13 JSE ETF surveillance triggers are ready for live dispatch.`;
    const mailSubject = '[JSE ETF Analyzer] Test Alert Delivery Confirmation';
    const mailBody = `JSE ETF Analyzer — Test Alert Notification\n\nYour SMTP Email channel is configured and operational.\nTimestamp: ${nowStr} SAST\n\nAll 13 JSE ETF surveillance triggers are ready for live dispatch.`;

    for (const target of targets) {
        if (target === 'telegram') {
            if (ch === 'all' && !creds.telegram.enabled) continue;
            try {
                await sendTelegram(creds.telegram.token, creds.telegram.chatId, tgHtml);
                sent++;
                results.push({ channel: 'telegram', status: 'SENT' });
                appendLog(store, { channel: 'telegram', event_type: 'test', status: 'SENT', recipient: creds.telegram.chatId || 'chat', subject: 'Test Alert' });
            } catch (e) {
                failed++;
                results.push({ channel: 'telegram', status: 'FAILED', error_detail: e.message });
                appendLog(store, { channel: 'telegram', event_type: 'test', status: 'FAILED', recipient: creds.telegram.chatId || 'chat', subject: 'Test Alert', error_detail: e.message });
            }
        } else if (target === 'email') {
            if (ch === 'all' && !creds.email.enabled) continue;
            try {
                await sendSmtpEmail(creds.email, mailSubject, mailBody);
                sent++;
                results.push({ channel: 'email', status: 'SENT' });
                appendLog(store, { channel: 'email', event_type: 'test', status: 'SENT', recipient: creds.email.recipients.join(', '), subject: mailSubject });
            } catch (e) {
                failed++;
                results.push({ channel: 'email', status: 'FAILED', error_detail: e.message });
                appendLog(store, { channel: 'email', event_type: 'test', status: 'FAILED', recipient: creds.email.recipients.join(', ') || 'unconfigured', subject: mailSubject, error_detail: e.message });
            }
        } else if (target === 'webhook') {
            if (ch === 'all' && !creds.webhook.enabled) continue;
            try {
                await sendWebhook(creds.webhook.url, creds.webhook.secret, {
                    source: 'JSE ETF Analyzer',
                    type: 'test_notification',
                    content: `🔔 JSE ETF Analyzer — Webhook Test Alert verified at ${nowStr} SAST.`,
                    text: `🔔 JSE ETF Analyzer — Webhook Test Alert verified at ${nowStr} SAST.`,
                    timestamp: new Date().toISOString()
                });
                sent++;
                results.push({ channel: 'webhook', status: 'SENT' });
                appendLog(store, { channel: 'webhook', event_type: 'test', status: 'SENT', recipient: creds.webhook.url || 'webhook', subject: 'Test Webhook' });
            } catch (e) {
                failed++;
                results.push({ channel: 'webhook', status: 'FAILED', error_detail: e.message });
                appendLog(store, { channel: 'webhook', event_type: 'test', status: 'FAILED', recipient: creds.webhook.url || 'webhook', subject: 'Test Webhook', error_detail: e.message });
            }
        }
    }

    saveStore(rootDir, store);
    return {
        sent,
        failed,
        results,
        message: results.length === 0 ? 'No external notification channels are currently enabled.' : undefined
    };
}

async function dispatchAlertPayload(rootDir, { events = [], digest = null, force = false } = {}) {
    const store = loadStore(rootDir);
    const cfg = store.config;
    const creds = resolveCredentials(store);

    let sent = 0;
    let failed = 0;
    const results = [];

    if (digest) {
        if (!force && !cfg.send_daily_digest) {
            return { sent: 0, failed: 0, results: [], message: 'Digest delivery is disabled in channel settings.' };
        }
        const total = digest.total_events || 0;
        const unread = digest.unacknowledged_events || 0;
        const lines = (digest.events || []).slice(0, 12).map(ev =>
            `• [${ev.severity}] ${ev.ticker || 'ETF'} — ${ev.title} (${ev.observed_value || ''})`
        );
        const tgHtml = `<b>📊 JSE ETF Analyzer — ${escapeHtml(digest.window_hours || 24)}H Alert Digest</b>\n`
            + `Total Events: <b>${total}</b> | Unread: <b>${unread}</b>\n\n`
            + (lines.length ? lines.map(escapeHtml).join('\n') : 'No triggered ETF alerts in this window.');
        const mailSubject = `[JSE ETF Analyzer] ${digest.window_hours || 24}H ETF Alert Digest (${total} events, ${unread} unread)`;
        const mailBody = `JSE ETF Analyzer — ${digest.window_hours || 24}H Alert Digest\nTotal Events: ${total} | Unread: ${unread}\n\n${lines.length ? lines.join('\n') : 'No triggered ETF alerts in this window.'}`;

        if (creds.telegram.enabled) {
            try {
                await sendTelegram(creds.telegram.token, creds.telegram.chatId, tgHtml);
                sent++;
                results.push({ channel: 'telegram', status: 'SENT' });
                appendLog(store, { channel: 'telegram', event_type: 'digest', status: 'SENT', recipient: creds.telegram.chatId || 'chat', subject: mailSubject });
            } catch (e) {
                failed++;
                results.push({ channel: 'telegram', status: 'FAILED', error_detail: e.message });
                appendLog(store, { channel: 'telegram', event_type: 'digest', status: 'FAILED', recipient: creds.telegram.chatId || 'chat', subject: mailSubject, error_detail: e.message });
            }
        }
        if (creds.email.enabled) {
            try {
                await sendSmtpEmail(creds.email, mailSubject, mailBody);
                sent++;
                results.push({ channel: 'email', status: 'SENT' });
                appendLog(store, { channel: 'email', event_type: 'digest', status: 'SENT', recipient: creds.email.recipients.join(', '), subject: mailSubject });
            } catch (e) {
                failed++;
                results.push({ channel: 'email', status: 'FAILED', error_detail: e.message });
                appendLog(store, { channel: 'email', event_type: 'digest', status: 'FAILED', recipient: creds.email.recipients.join(', '), subject: mailSubject, error_detail: e.message });
            }
        }
        if (creds.webhook.enabled) {
            try {
                await sendWebhook(creds.webhook.url, creds.webhook.secret, {
                    source: 'JSE ETF Analyzer',
                    type: 'alert_digest',
                    content: mailBody.slice(0, 1900),
                    text: mailBody.slice(0, 1900),
                    digest
                });
                sent++;
                results.push({ channel: 'webhook', status: 'SENT' });
                appendLog(store, { channel: 'webhook', event_type: 'digest', status: 'SENT', recipient: creds.webhook.url, subject: mailSubject });
            } catch (e) {
                failed++;
                results.push({ channel: 'webhook', status: 'FAILED', error_detail: e.message });
                appendLog(store, { channel: 'webhook', event_type: 'digest', status: 'FAILED', recipient: creds.webhook.url, subject: mailSubject, error_detail: e.message });
            }
        }
        saveStore(rootDir, store);
        return { sent, failed, results, message: results.length === 0 ? 'No external channels enabled.' : undefined };
    }

    if (!force && !cfg.send_alerts) {
        return { sent: 0, failed: 0, results: [], message: 'Real-time alert forwarding is paused.' };
    }

    const eligible = (events || []).filter(ev => severityMeetsMinimum(ev.severity, cfg.min_severity));
    if (eligible.length === 0) {
        return { sent: 0, failed: 0, results: [], message: 'No events met minimum severity threshold.' };
    }

    const tgEvents = eligible.filter(ev => !ev.channels || ev.channels.includes('telegram'));
    const mailEvents = eligible.filter(ev => !ev.channels || ev.channels.includes('email'));
    const whEvents = eligible.filter(ev => !ev.channels || ev.channels.includes('webhook'));

    if (creds.telegram.enabled && tgEvents.length > 0) {
        const body = `<b>🚨 JSE ETF Alert Trigger (${tgEvents.length})</b>\n\n` + tgEvents.slice(0, 10).map(ev =>
            `<b>[${escapeHtml(ev.severity)}] ${escapeHtml(ev.ticker || 'ETF')}</b> — ${escapeHtml(ev.title)}\n${escapeHtml(ev.message)}`
        ).join('\n\n');
        try {
            await sendTelegram(creds.telegram.token, creds.telegram.chatId, body);
            sent++;
            results.push({ channel: 'telegram', status: 'SENT', count: tgEvents.length });
            appendLog(store, { channel: 'telegram', event_type: 'alert', status: 'SENT', recipient: creds.telegram.chatId || 'chat', subject: tgEvents[0].title });
        } catch (e) {
            failed++;
            results.push({ channel: 'telegram', status: 'FAILED', error_detail: e.message });
            appendLog(store, { channel: 'telegram', event_type: 'alert', status: 'FAILED', recipient: creds.telegram.chatId || 'chat', subject: tgEvents[0].title, error_detail: e.message });
        }
    }

    if (creds.email.enabled && mailEvents.length > 0) {
        const subject = mailEvents.length === 1
            ? `[JSE ETF Alert - ${mailEvents[0].severity}] ${mailEvents[0].title}`
            : `[JSE ETF Alerts] ${mailEvents.length} New Triggered ETF Alert(s)`;
        const body = mailEvents.map(ev =>
            `[${ev.severity}] ${ev.ticker || 'ALL ETFs'} | ${ev.alert_type}\n${ev.title}\n${ev.message}\nObserved: ${ev.observed_value || '—'}`
        ).join('\n\n---\n\n');
        try {
            await sendSmtpEmail(creds.email, subject, body);
            sent++;
            results.push({ channel: 'email', status: 'SENT', count: mailEvents.length });
            appendLog(store, { channel: 'email', event_type: 'alert', status: 'SENT', recipient: creds.email.recipients.join(', '), subject });
        } catch (e) {
            failed++;
            results.push({ channel: 'email', status: 'FAILED', error_detail: e.message });
            appendLog(store, { channel: 'email', event_type: 'alert', status: 'FAILED', recipient: creds.email.recipients.join(', '), subject, error_detail: e.message });
        }
    }

    if (creds.webhook.enabled && whEvents.length > 0) {
        const summary = whEvents.slice(0, 8).map(ev => `• [${ev.severity}] ${ev.ticker || 'ETF'}: ${ev.title} (${ev.observed_value || ''})`).join('\n');
        try {
            await sendWebhook(creds.webhook.url, creds.webhook.secret, {
                source: 'JSE ETF Analyzer',
                type: 'alert_events',
                content: `🚨 **JSE ETF Alert Trigger (${whEvents.length})**\n${summary}`.slice(0, 1900),
                text: `🚨 JSE ETF Alert Trigger (${whEvents.length})\n${summary}`.slice(0, 1900),
                events: whEvents
            });
            sent++;
            results.push({ channel: 'webhook', status: 'SENT', count: whEvents.length });
            appendLog(store, { channel: 'webhook', event_type: 'alert', status: 'SENT', recipient: creds.webhook.url, subject: whEvents[0].title });
        } catch (e) {
            failed++;
            results.push({ channel: 'webhook', status: 'FAILED', error_detail: e.message });
            appendLog(store, { channel: 'webhook', event_type: 'alert', status: 'FAILED', recipient: creds.webhook.url, subject: whEvents[0].title, error_detail: e.message });
        }
    }

    saveStore(rootDir, store);
    return { sent, failed, results };
}

// ─── Modular Route Handler ────────────────────────────────────────────────────
async function handleAlertsRoutes(req, res, safeUrl, ctx = {}) {
    if (!safeUrl.startsWith('/api/alerts/')) return false;
    const rootDir = ctx.rootDir || path.resolve(__dirname, '../..');

    try {
        if (safeUrl === '/api/alerts/notifications/config' && req.method === 'GET') {
            sendJson(req, res, 200, getConfigStatus(rootDir));
            return true;
        }
        if (safeUrl === '/api/alerts/notifications/config' && (req.method === 'PUT' || req.method === 'POST')) {
            const payload = await readJsonBody(req);
            sendJson(req, res, 200, updateConfig(rootDir, payload));
            return true;
        }
        if (safeUrl === '/api/alerts/notifications/telegram/detect-chat' && req.method === 'POST') {
            const payload = await readJsonBody(req);
            const result = await detectTelegramChats(rootDir, { botToken: payload.telegram_bot_token });
            sendJson(req, res, 200, result);
            return true;
        }
        if (safeUrl === '/api/alerts/notifications/test' && req.method === 'POST') {
            const payload = await readJsonBody(req);
            const result = await sendTestNotification(rootDir, payload.channel || 'all');
            sendJson(req, res, 200, result);
            return true;
        }
        if (safeUrl === '/api/alerts/notifications/dispatch' && req.method === 'POST') {
            const payload = await readJsonBody(req);
            const result = await dispatchAlertPayload(rootDir, payload);
            sendJson(req, res, 200, result);
            return true;
        }
        if (safeUrl === '/api/alerts/notifications/logs' && req.method === 'GET') {
            const urlObj = new URL(req.url || '/', `http://${req.headers?.host || 'localhost'}`);
            const limit = Math.max(1, Math.min(200, parseInt(urlObj.searchParams.get('limit') || '50', 10) || 50));
            const store = loadStore(rootDir);
            sendJson(req, res, 200, { logs: (store.logs || []).slice(0, limit) });
            return true;
        }
    } catch (err) {
        sendJson(req, res, err.statusCode || 400, { error: err.message || 'Alerts request failed' });
        return true;
    }

    return false;
}

module.exports = {
    handleAlertsRoutes,
    getConfigStatus,
    updateConfig,
    detectTelegramChats,
    sendTestNotification,
    dispatchAlertPayload
};
