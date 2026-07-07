require('dotenv').config();

const express = require('express');
const cors = require('cors');
const multer = require('multer');
const pdfParse = require('pdf-parse');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const OpenAI = require('openai');

const app = express();
const PORT = process.env.PORT || 3001;
const MAX_TEXT_LENGTH = 50000; // ~12k tokens — well within all model limits

// ── CORS — allow Chrome extension + localhost ─────────────────────────────────
app.use(cors({
    origin: (origin, callback) => {
        if (
            !origin ||
            origin.startsWith('chrome-extension://') ||
            origin.includes('localhost') ||
            origin.includes('127.0.0.1')
        ) {
            callback(null, true);
        } else {
            callback(new Error('CORS: Origin not allowed'));
        }
    },
    methods: ['GET', 'POST'],
    allowedHeaders: ['Content-Type'],
}));

app.use(express.json({ limit: '10mb' }));

// Multer — resume file uploads, memory storage (no temp files on disk)
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
        const allowed = ['application/pdf', 'text/plain'];
        if (allowed.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error('Only PDF and plain text files are accepted.'));
        }
    },
});

// ── Provider clients (same pattern as k6-whisperer) ──────────────────────────

const googleClient = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '');

const groqClient = process.env.GROQ_API_KEY
    ? new OpenAI({ apiKey: process.env.GROQ_API_KEY, baseURL: 'https://api.groq.com/openai/v1' })
    : null;

const openRouterClient = process.env.OPENROUTER_API_KEY
    ? new OpenAI({ apiKey: process.env.OPENROUTER_API_KEY, baseURL: 'https://openrouter.ai/api/v1' })
    : null;

const ollamaClient = new OpenAI({
    apiKey: 'ollama',
    baseURL: process.env.OLLAMA_BASE_URL || 'http://localhost:11434/v1',
});

// ── Model registry ────────────────────────────────────────────────────────────

const SUPPORTED_MODELS = {
    // Google Gemini
    'gemini-2.0-flash': { provider: 'google',      apiModel: 'gemini-2.0-flash',                             label: 'Gemini 2.0 Flash',      description: 'Google · Fast & capable',       requiresKey: 'GEMINI_API_KEY' },
    'gemini-2.5-flash': { provider: 'google',      apiModel: 'gemini-2.5-flash',                             label: 'Gemini 2.5 Flash',      description: 'Google · Latest flash',         requiresKey: 'GEMINI_API_KEY' },
    'gemini-2.5-pro':   { provider: 'google',      apiModel: 'gemini-2.5-pro',                               label: 'Gemini 2.5 Pro',        description: 'Google · Most capable',         requiresKey: 'GEMINI_API_KEY' },
    'gemini-1.5-flash': { provider: 'google',      apiModel: 'gemini-1.5-flash',                             label: 'Gemini 1.5 Flash',      description: 'Google · Stable & fast',        requiresKey: 'GEMINI_API_KEY' },
    'gemini-1.5-pro':   { provider: 'google',      apiModel: 'gemini-1.5-pro',                               label: 'Gemini 1.5 Pro',        description: 'Google · Stable, high quality', requiresKey: 'GEMINI_API_KEY' },

    // Groq (free tier)
    'groq/llama-3.3-70b': { provider: 'groq',      apiModel: 'llama-3.3-70b-versatile',                     label: 'Llama 3.3 70B',         description: 'Groq · Free · Very fast',       requiresKey: 'GROQ_API_KEY' },
    'groq/llama-3.1-8b':  { provider: 'groq',      apiModel: 'llama-3.1-8b-instant',                        label: 'Llama 3.1 8B',          description: 'Groq · Free · Fastest',         requiresKey: 'GROQ_API_KEY' },
    'groq/gemma2-9b':     { provider: 'groq',      apiModel: 'gemma2-9b-it',                                 label: 'Gemma 2 9B',            description: 'Groq · Free · Google model',    requiresKey: 'GROQ_API_KEY' },

    // OpenRouter (free models)
    'openrouter/llama-3.1-8b': { provider: 'openrouter', apiModel: 'meta-llama/llama-3.1-8b-instruct:free', label: 'Llama 3.1 8B',          description: 'OpenRouter · Free',             requiresKey: 'OPENROUTER_API_KEY' },
    'openrouter/mistral-7b':   { provider: 'openrouter', apiModel: 'mistralai/mistral-7b-instruct:free',    label: 'Mistral 7B',            description: 'OpenRouter · Free',             requiresKey: 'OPENROUTER_API_KEY' },

    // Ollama (fully local — no key needed)
    'ollama/llama3':    { provider: 'ollama', apiModel: 'llama3',    label: 'Llama 3 (Local)',    description: 'Ollama · Free · Local',        requiresKey: null },
    'ollama/mistral':   { provider: 'ollama', apiModel: 'mistral',   label: 'Mistral (Local)',    description: 'Ollama · Free · Local',        requiresKey: null },
    'ollama/codellama': { provider: 'ollama', apiModel: 'codellama', label: 'CodeLlama (Local)',  description: 'Ollama · Free · Code-focused', requiresKey: null },
};

const DEFAULT_MODEL = 'gemini-2.0-flash';

function isModelAvailable(modelId) {
    const config = SUPPORTED_MODELS[modelId];
    if (!config) return false;
    if (!config.requiresKey) return true;
    return !!process.env[config.requiresKey];
}

async function generateText(modelId, prompt) {
    const config = SUPPORTED_MODELS[modelId] || SUPPORTED_MODELS[DEFAULT_MODEL];

    if (config.provider === 'google') {
        const model = googleClient.getGenerativeModel({ model: config.apiModel });
        const result = await model.generateContent(prompt);
        return result.response.text();
    }

    const clients = { groq: groqClient, openrouter: openRouterClient, ollama: ollamaClient };
    const client = clients[config.provider];

    if (!client) {
        throw new Error(`Provider '${config.provider}' is not configured. Add the required API key to your .env file.`);
    }

    const result = await client.chat.completions.create({
        model: config.apiModel,
        messages: [{ role: 'user', content: prompt }],
    });

    return result.choices[0].message.content;
}

// ── Prompt builders ───────────────────────────────────────────────────────────

function buildMatchAnalysisPrompt(resumeText, jobDescription) {
    return `You are an expert career coach and ATS specialist.

Resume:
${resumeText}

Job Description:
${jobDescription}

Start your response with a single line in this exact format:
SCORE: [X]/100 — [one-sentence verdict]

Then provide the following sections:
1. EXPERIENCE FIT — Infer the candidate's approximate total years of experience (YOE) from their resume. State the years of experience required or implied by the JD (look for explicit requirements like "5+ years" and infer from seniority level/title). Flag if there is an over- or under-qualification gap and how significant it is.
2. STRENGTHS — Skills/experience that strongly align. Be specific. Only reference skills that appear explicitly in the resume or JD — do not infer or assume unstated skills.
3. GAPS — Required skills or keywords missing from the resume. Only list gaps that are explicitly stated or clearly implied by the JD.
4. REMOVE / DEPRIORITIZE — Things that don't add value for this role.
5. RECOMMENDED ADDITIONS — Concrete bullet points or phrases to add.
6. KEYWORDS TO INCORPORATE — Exact terms from the JD to weave in.
7. QUICK WINS — The 3 highest-impact changes the candidate can make in under 30 minutes (e.g. add a keyword, reorder a bullet, rename a section title).

Rules:
- Every sentence must be specific to this resume and this job description.
- Do not include generic career advice, motivational statements, or padding.
- If the JD does not specify something, say so rather than guessing.
- Use plain text with clear section headers.`;
}

function buildCoverLetterPrompt(resumeText, jobDescription, companyName) {
    return `You are an expert career coach and professional writer.

Resume:
${resumeText}

Job Description:
${jobDescription}
${companyName ? `\nCompany: ${companyName}` : ''}

Write a compelling, personalized cover letter (target 250–350 words) that:
- Opens with a strong hook. ${companyName ? `Reference something specific about ${companyName} — its mission, a known product, or a challenge in its space.` : 'Do not open with a generic line.'}
- Connects specific resume achievements to the job requirements
- Uses keywords from the job description naturally
- Matches the seniority tone of the role (senior roles should project leadership/ownership; junior roles should project eagerness and growth)
- If the candidate's YOE is lower than required, briefly address it with confidence — reframe as high-impact experience over volume
- Closes with a confident call to action

Never use: "I am writing to apply", "I am a passionate", "I would be a great fit",
"I am excited to", "leverage my skills", "team player", "results-driven", "dynamic".

Do not include generic statements. Every sentence must be specific to this resume and this job.
If the JD does not specify something about the company, do not invent it.

Output only the cover letter text, no extra commentary.`;
}

function buildBulletRewritePrompt(resumeText, jobDescription, bullets) {
    return `You are an expert resume writer and ATS specialist.

Job Description:
${jobDescription}
${resumeText ? `\nCandidate's full resume context:\n${resumeText}` : ''}

Current resume bullets to rewrite:
${bullets}

For each bullet, output in this exact format:
ORIGINAL: [original bullet text]
REWRITTEN: [improved bullet]
CHANGE: [one sentence explaining the key improvement made]

Rules for rewriting:
- Use strong action verbs
- Incorporate keywords and terminology from the JD
- Quantify impact where a real metric could exist — add a [METRIC: describe what to fill in] placeholder and note what the candidate should measure. If quantification genuinely does not apply to the bullet, do not force it.
- Match the seniority level of the JD — infer the expected level (junior/mid/senior/staff/principal) from the title and requirements, then calibrate language accordingly (senior roles should emphasise ownership, scale, and cross-functional impact)
- Only reference skills that appear in the resume or JD — do not invent new claims
- Do not pad with generic phrases. Every word must add value.`;
}

function buildInterviewQuestionsPrompt(resumeText, jobDescription) {
    return `You are an expert hiring manager and interview coach.
${resumeText ? `\nCandidate's Resume:\n${resumeText}` : ''}

Job Description:
${jobDescription}

First, output a single bracketed context line in this exact format:
[Candidate: ~X YOE | Role: [seniority level] | Gap: [None / Minor / Moderate / Significant over- or under-qualification]]

Then generate 15 interview questions this candidate is likely to face, organized into:

TECHNICAL / ROLE-SPECIFIC (5 questions)
Questions directly testing skills mentioned in the JD. Calibrate difficulty to the JD's seniority level.

BEHAVIORAL (5 questions)
STAR-format questions based on responsibilities in the JD. If the candidate appears under-qualified in YOE, include at least one question probing how they handle scope or scale beyond their experience.

RESUME-SPECIFIC (3 questions)
Questions about gaps, transitions, or notable items in this specific resume.

CULTURE / MOTIVATION (2 questions)
Questions about fit and motivation for this specific role/company.

For each question output:
Q: [question]
Approach: [2–3 sentence answer skeleton — the key points to hit, not a full script]

Rules:
- Every question must be specific to this resume and JD — no generic filler questions.
- Do not include generic interview advice or padding.
- If the JD does not specify something, do not invent it.`;
}

// ── Routes ────────────────────────────────────────────────────────────────────

app.get('/health', (_req, res) => {
    res.json({ status: 'ok', version: '1.0.0' });
});

app.get('/models', (_req, res) => {
    const models = Object.entries(SUPPORTED_MODELS)
        .filter(([id]) => isModelAvailable(id))
        .map(([id, cfg]) => ({
            id,
            label: cfg.label,
            description: cfg.description,
            provider: cfg.provider,
        }));

    res.json({ models, default: DEFAULT_MODEL });
});

app.post('/upload-resume', upload.single('resume'), async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: 'No file uploaded.' });
    }

    try {
        let text = '';

        if (req.file.mimetype === 'application/pdf') {
            const parsed = await pdfParse(req.file.buffer);
            text = parsed.text;
        } else {
            text = req.file.buffer.toString('utf-8');
        }

        text = text.trim();
        if (!text) {
            return res.status(400).json({ error: 'Could not extract any text from the uploaded file.' });
        }

        res.json({ text });
    } catch (err) {
        console.error('Resume upload error:', err);
        res.status(500).json({ error: 'Failed to process the uploaded file.' });
    }
});

app.post('/analyze', async (req, res) => {
    const { resumeText, jobDescription, modelId } = req.body;

    if (!resumeText || !jobDescription) {
        return res.status(400).json({ error: 'resumeText and jobDescription are required.' });
    }
    if (resumeText.length > MAX_TEXT_LENGTH || jobDescription.length > MAX_TEXT_LENGTH) {
        return res.status(400).json({ error: 'Text input is too long (max 50,000 characters each).' });
    }

    try {
        const prompt = buildMatchAnalysisPrompt(resumeText, jobDescription);
        const result = await generateText(modelId || DEFAULT_MODEL, prompt);
        res.json({ result });
    } catch (err) {
        console.error('Analyze error:', err);
        res.status(500).json({ error: err.message || 'Analysis failed.' });
    }
});

app.post('/cover-letter', async (req, res) => {
    const { resumeText, jobDescription, companyName, modelId } = req.body;

    if (!resumeText || !jobDescription) {
        return res.status(400).json({ error: 'resumeText and jobDescription are required.' });
    }
    if (resumeText.length > MAX_TEXT_LENGTH || jobDescription.length > MAX_TEXT_LENGTH) {
        return res.status(400).json({ error: 'Text input is too long (max 50,000 characters each).' });
    }

    const sanitizedCompany = typeof companyName === 'string' ? companyName.slice(0, 200) : '';

    try {
        const prompt = buildCoverLetterPrompt(resumeText, jobDescription, sanitizedCompany);
        const result = await generateText(modelId || DEFAULT_MODEL, prompt);
        res.json({ result });
    } catch (err) {
        console.error('Cover letter error:', err);
        res.status(500).json({ error: err.message || 'Cover letter generation failed.' });
    }
});

app.post('/rewrite-bullets', async (req, res) => {
    const { resumeText, jobDescription, bullets, modelId } = req.body;

    if (!jobDescription || !bullets) {
        return res.status(400).json({ error: 'jobDescription and bullets are required.' });
    }
    if (jobDescription.length > MAX_TEXT_LENGTH || bullets.length > MAX_TEXT_LENGTH) {
        return res.status(400).json({ error: 'Text input is too long (max 50,000 characters each).' });
    }

    try {
        const prompt = buildBulletRewritePrompt(resumeText || '', jobDescription, bullets);
        const result = await generateText(modelId || DEFAULT_MODEL, prompt);
        res.json({ result });
    } catch (err) {
        console.error('Bullet rewrite error:', err);
        res.status(500).json({ error: err.message || 'Bullet rewrite failed.' });
    }
});

app.post('/interview-questions', async (req, res) => {
    const { resumeText, jobDescription, modelId } = req.body;

    if (!jobDescription) {
        return res.status(400).json({ error: 'jobDescription is required.' });
    }
    if (jobDescription.length > MAX_TEXT_LENGTH) {
        return res.status(400).json({ error: 'Job description is too long (max 50,000 characters).' });
    }

    try {
        const prompt = buildInterviewQuestionsPrompt(resumeText || '', jobDescription);
        const result = await generateText(modelId || DEFAULT_MODEL, prompt);
        res.json({ result });
    } catch (err) {
        console.error('Interview questions error:', err);
        res.status(500).json({ error: err.message || 'Interview question generation failed.' });
    }
});

// ── Start ─────────────────────────────────────────────────────────────────────

app.listen(PORT, () => {
    const available = Object.keys(SUPPORTED_MODELS).filter(isModelAvailable);
    console.log(`\nApplication Whisperer server running on http://localhost:${PORT}`);
    console.log(`Available models: ${available.join(', ') || 'none — add API keys to .env'}\n`);
});

process.on('unhandledRejection', (reason) => {
    console.error('Unhandled rejection:', reason);
});