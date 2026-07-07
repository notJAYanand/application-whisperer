# Application Whisperer

A Chrome extension that uses AI to help you tailor job applications — resume analysis, ATS scoring, cover letter generation, bullet rewrites, and interview prep. All LLM calls run through a local Express server, so your API keys never touch the extension bundle.

![Chrome Extension](https://img.shields.io/badge/Chrome-Extension-4285F4?logo=googlechrome&logoColor=white)
![Manifest V3](https://img.shields.io/badge/Manifest-V3-green)
![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?logo=nodedotjs&logoColor=white)

---

## Features

| Tab | Description |
|---|---|
| **Resume** | Upload a PDF/TXT (parsed server-side) or paste text; persists across sessions |
| **Analyze** | Auto-extracts job descriptions from any job board and runs a full ATS match analysis |
| **Cover Letter** | Generates a tailored cover letter from your resume + the job description |
| **Bullets** | Rewrites your existing resume bullets using the JD's language and keywords |
| **Interview** | Predicts 15 interview questions — technical, behavioral, resume-specific, and culture-fit |
| **Tracker** | Saves jobs locally with a click-to-cycle status: `saved → applied → interview → offer → rejected` |

**Supported LLM providers** (configured via `.env`):

| Provider | Models | Cost |
|---|---|---|
| Google Gemini | 2.5 Pro, 2.5 Flash, 2.0 Flash, 1.5 Pro/Flash | Free tier available |
| Groq | Llama 3.3 70B, Llama 3.1 8B, Gemma 2 9B | Free tier |
| OpenRouter | Llama 3.1 8B, Mistral 7B | Free models available |
| Ollama | Llama 3, Mistral, CodeLlama | Fully local, free |

**Supported job boards** (auto-extraction):
LinkedIn · Indeed · Greenhouse · Lever · Workday · Ashby · Rippling · any generic page

---

## Project Structure

```
application-whisperer/
├── server/
│   ├── server.js          ← Express API — LLM routing, PDF parsing, all endpoints
│   ├── package.json
│   └── .env.example       ← Copy to .env and add your API keys
└── extension/
    ├── manifest.json      ← Manifest V3
    ├── background/
    │   └── service-worker.js   ← Opens side panel; injects JD extractor into active tab
    └── sidepanel/
        ├── sidepanel.html
        ├── sidepanel.css
        └── sidepanel.js
```

---

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) 18+
- Google Chrome (or any Chromium browser)
- At least one API key (or [Ollama](https://ollama.com/) for fully local use)

### 1. Set up the server

```bash
cd server
cp .env.example .env
```

Open `.env` and add your API keys:

```env
PORT=3001

# Get a free key at https://aistudio.google.com/app/apikey
GEMINI_API_KEY=your_key_here

# Free tier at https://console.groq.com
GROQ_API_KEY=your_key_here

# Free models at https://openrouter.ai
OPENROUTER_API_KEY=your_key_here

# For Ollama (local, no key needed) — install from https://ollama.com
OLLAMA_BASE_URL=http://localhost:11434/v1
```

You only need to fill in the providers you want to use. Then start the server:

```bash
npm install
npm start
```

The server runs on `http://localhost:3001`. You should see the available models listed in the console.

### 2. Load the Chrome extension

1. Open `chrome://extensions`
2. Enable **Developer mode** (toggle in the top-right)
3. Click **Load unpacked** and select the `extension/` folder
4. Pin **Application Whisperer** from the extensions menu

### 3. Use it

1. Click the extension icon — the side panel opens beside your current tab
2. Go to the **Resume** tab and upload your PDF or paste your resume text, then click **Save Resume**
3. Navigate to any job posting
4. Go to the **Analyze** tab, click **⚡ Extract from Page**, then **Analyze Match**
5. The same extracted JD is available on the Cover Letter, Bullets, and Interview tabs

---

## API Endpoints

The server exposes these endpoints (all on `http://localhost:3001`):

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Server health check |
| `GET` | `/models` | Returns available models based on configured API keys |
| `POST` | `/upload-resume` | Accepts PDF or TXT file, returns extracted text |
| `POST` | `/analyze` | Match analysis — ATS score, strengths, gaps, keywords |
| `POST` | `/cover-letter` | Generates a tailored cover letter |
| `POST` | `/rewrite-bullets` | Rewrites resume bullets using JD language |
| `POST` | `/interview-questions` | Predicts 15 interview questions |

---

## Security Notes

- **API keys** are stored in `.env` on your machine and never bundled into the extension
- **Resume text** is stored in `chrome.storage.local` — never sent anywhere except to your own local server
- The server only accepts requests from `chrome-extension://`, `localhost`, and `127.0.0.1` origins
- All user-provided HTML is escaped before being rendered in the side panel

---

## Development

```bash
# Start the server with auto-reload
cd server
npm run dev   # requires nodemon: npm install -g nodemon

# Reload the extension after making changes to extension/ files:
# chrome://extensions → click the refresh icon on the extension card
```

---

## Acknowledgements

LLM provider routing pattern adapted from [k6-whisperer](https://github.com/notjayanand/k6-whisperer).
