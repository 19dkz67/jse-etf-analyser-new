const { createClient } = require('@supabase/supabase-js');
const zlib = require('zlib');

const SUPABASE_URL = process.env.SUPABASE_URL || "https://swkwxeobnxgfhmvjwcmm.supabase.co";
// Primary: environment service role key; Fallbacks: service role key or anon key
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 
                             process.env.SUPABASE_SERVICE_KEY || 
                             "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN3a3d4ZW9ibnhnZmhtdmp3Y21tIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc3OTcxMzgxNiwiZXhwIjoyMDk1Mjg5ODE2fQ.S-k3f73DtC5rvGAA2T1bFCvb4WMIsDbh8SYBICTcxA8";

const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

function setCors(res) {
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
    res.setHeader(
        'Access-Control-Allow-Headers',
        'Authorization, X-API-Key, X-Gemini-Api-Key, X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
    );
}

function sendJson(req, res, statusCode, data) {
    setCors(res);
    const body = JSON.stringify(data);
    const acceptEncoding = (req.headers && req.headers['accept-encoding']) || '';
    if (acceptEncoding.includes('gzip')) {
        zlib.gzip(Buffer.from(body, 'utf8'), (err, compressed) => {
            if (err) {
                res.writeHead(statusCode, { 'Content-Type': 'application/json' });
                res.end(body);
            } else {
                res.writeHead(statusCode, {
                    'Content-Type': 'application/json',
                    'Content-Encoding': 'gzip'
                });
                res.end(compressed);
            }
        });
    } else {
        res.writeHead(statusCode, { 'Content-Type': 'application/json' });
        res.end(body);
    }
}

async function parseBody(req) {
    if (req.body && typeof req.body === 'object') return req.body;
    if (req.body && typeof req.body === 'string') {
        try { return JSON.parse(req.body); } catch(e) { return {}; }
    }
    return new Promise((resolve) => {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
            try {
                resolve(body ? JSON.parse(body) : {});
            } catch(e) {
                resolve({});
            }
        });
        req.on('error', () => resolve({}));
    });
}

function getDbUserId(userId) {
    if (!userId) return "00000000-0000-0000-0000-000000000000";
    if (userId.includes("-") && userId.length === 36) {
        return userId;
    }
    const cleaned = userId.replace(/[^a-f0-9]/gi, "").toLowerCase();
    const padded = cleaned.padEnd(32, "0").slice(0, 32);
    return `${padded.slice(0,8)}-${padded.slice(8,12)}-${padded.slice(12,16)}-${padded.slice(16,20)}-${padded.slice(20,32)}`;
}

async function ensureDbUserExists(userId) {
    if (!userId) return;
    try {
        await supabaseAdmin.auth.admin.createUser({
            id: userId,
            email: `mock_${userId.slice(0, 8)}@mock-tracker.com`,
            password: 'DefaultPassword123!',
            email_confirm: true
        });
    } catch (e) {
        // Silently ignore if already exists
    }
}

module.exports = {
    supabaseAdmin,
    SUPABASE_URL,
    SUPABASE_SERVICE_KEY,
    setCors,
    sendJson,
    parseBody,
    getDbUserId,
    ensureDbUserExists
};
