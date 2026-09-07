const { SUPABASE_URL, setCors, sendJson } = require('./_lib/supabase');

module.exports = (req, res) => {
    setCors(res);
    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }

    sendJson(req, res, 200, {
        SUPABASE_URL: SUPABASE_URL,
        SUPABASE_KEY: process.env.SUPABASE_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN3a3d4ZW9ibnhnZmhtdmp3Y21tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk3MTM4MTYsImV4cCI6MjA5NTI4OTgxNn0.J5g7zu_gm7QNcWuoWw3KTzR9rLKEAdgnozQT0mz1rlU",
        hasOpenaiKey: !!process.env.OPENAI_API_KEY,
        hasExaKey: !!process.env.EXA_API_KEY
    });
};
