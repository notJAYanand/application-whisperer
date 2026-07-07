'use strict';

const BACKEND = 'http://localhost:3001';

// ── State ─────────────────────────────────────────────────────────────────────

let currentModel = '';
let savedResume  = '';
let currentJD    = '';

// ── Boot ──────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', async () => {
    await Promise.all([
        loadModels(),
        loadSavedData(),
        loadTracker(),
    ]);

    checkBackendHealth();
    setupGlobalDelegation();
    setupTabs();
    setupResumeTab();
    setupAnalyzeTab();
    setupCoverLetterTab();
    setupBulletsTab();
    setupInterviewTab();
    setupTrackerTab();
});

// ── Global event delegation (replaces inline onclick — blocked by MV3 CSP) ───

function setupGlobalDelegation() {
    // Copy buttons use data-copy-target instead of onclick
    document.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-copy-target]');
        if (btn) copyResult(btn.dataset.copyTarget);
    });
}

// ── Backend health ────────────────────────────────────────────────────────────

async function checkBackendHealth() {
    const dot = document.getElementById('statusDot');
    try {
        const res = await fetch(`${BACKEND}/health`, { signal: AbortSignal.timeout(2500) });
        dot.className = `status-dot ${res.ok ? 'online' : 'offline'}`;
        dot.title = res.ok ? 'Backend online' : 'Backend returned an error';
    } catch {
        dot.className = 'status-dot offline';
        dot.title = 'Backend offline — run: npm start in the server/ folder';
    }
}

// ── Models ────────────────────────────────────────────────────────────────────

async function loadModels() {
    const sel = document.getElementById('modelSelect');
    try {
        const res = await fetch(`${BACKEND}/models`);
        if (!res.ok) throw new Error();
        const { models, default: defaultId } = await res.json();

        if (!models.length) {
            sel.innerHTML = '<option value="">No models — check .env file</option>';
            return;
        }

        sel.innerHTML = models
            .map(m => `<option value="${esc(m.id)}" ${m.id === defaultId ? 'selected' : ''}>${esc(m.label)} — ${esc(m.description)}</option>`)
            .join('');

        currentModel = sel.value;
        sel.addEventListener('change', () => { currentModel = sel.value; });
    } catch {
        sel.innerHTML = '<option value="">Server offline</option>';
    }
}

// ── Persistent storage ────────────────────────────────────────────────────────

async function loadSavedData() {
    const data = await chrome.storage.local.get(['resumeText', 'currentJD']);

    if (data.resumeText) {
        savedResume = data.resumeText;
        document.getElementById('resumeText').value = savedResume;
    }
    if (data.currentJD) {
        currentJD = data.currentJD;
        document.getElementById('jdText').value = currentJD;
        updateJDIndicators();
    }
}

async function saveJD(jd) {
    currentJD = jd;
    await chrome.storage.local.set({ currentJD: jd });
    updateJDIndicators();
}

function updateJDIndicators() {
    const ids = ['cl-jd-status', 'bullets-jd-status', 'interview-jd-status'];
    ids.forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        if (currentJD) {
            el.textContent = `✓ Using job description (${currentJD.length} chars)`;
            el.className = 'jd-indicator has-jd mb-8';
        } else {
            el.textContent = '⚠ No job description — extract one in the Analyze tab';
            el.className = 'jd-indicator no-jd mb-8';
        }
    });
}

// ── Tabs ──────────────────────────────────────────────────────────────────────

function setupTabs() {
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
            document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
            btn.classList.add('active');
            document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
            updateJDIndicators();
        });
    });
}

// ── Resume tab ────────────────────────────────────────────────────────────────

function setupResumeTab() {
    document.getElementById('uploadResumeBtn').addEventListener('click', () => {
        document.getElementById('resumeFile').click();
    });

    document.getElementById('resumeFile').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        showLoading('Parsing resume...');
        const form = new FormData();
        form.append('resume', file);

        try {
            const res  = await fetch(`${BACKEND}/upload-resume`, { method: 'POST', body: form });
            const data = await res.json();
            if (data.error) throw new Error(data.error);
            document.getElementById('resumeText').value = data.text;
            showStatus('uploadStatus', `✓ Parsed "${file.name}"`, 'success');
        } catch (err) {
            showStatus('uploadStatus', `✗ ${err.message}`, 'error');
        } finally {
            hideLoading();
            e.target.value = '';
        }
    });

    document.getElementById('saveResumeBtn').addEventListener('click', async () => {
        const text = document.getElementById('resumeText').value.trim();
        if (!text) { showStatus('resumeStatus', '✗ Resume is empty', 'error'); return; }
        savedResume = text;
        await chrome.storage.local.set({ resumeText: text });
        showStatus('resumeStatus', `✓ Resume saved (${text.length} chars)`, 'success');
    });

    document.getElementById('clearResumeBtn').addEventListener('click', async () => {
        document.getElementById('resumeText').value = '';
        savedResume = '';
        await chrome.storage.local.remove('resumeText');
        showStatus('resumeStatus', 'Resume cleared', '');
    });
}

// ── Analyze tab ───────────────────────────────────────────────────────────────

function setupAnalyzeTab() {
    const jdTextarea = document.getElementById('jdText');

    jdTextarea.addEventListener('input', () => saveJD(jdTextarea.value.trim()));

    document.getElementById('extractJdBtn').addEventListener('click', async () => {
        showLoading('Extracting job description...');
        try {
            const response = await chrome.runtime.sendMessage({ type: 'GET_JD' });
            if (response.error) throw new Error(response.error);
            if (!response.jd)   throw new Error('No job description found on this page. Try pasting it manually.');

            jdTextarea.value = response.jd;
            await saveJD(response.jd);
            showStatus('jdStatus', `✓ Extracted ${response.jd.length} characters`, 'success');
        } catch (err) {
            showStatus('jdStatus', `✗ ${err.message}`, 'error');
        } finally {
            hideLoading();
        }
    });

    document.getElementById('clearJdBtn').addEventListener('click', async () => {
        jdTextarea.value = '';
        await saveJD('');
        showStatus('jdStatus', 'Job description cleared', '');
    });

    document.getElementById('analyzeBtn').addEventListener('click', async () => {
        const jd = jdTextarea.value.trim();
        if (!savedResume) { showStatus('jdStatus', '✗ Save your resume first (Resume tab)', 'error'); return; }
        if (!jd)          { showStatus('jdStatus', '✗ Add a job description above', 'error'); return; }

        await saveJD(jd);
        showLoading('Analyzing match...');

        try {
            const res  = await apiFetch('/analyze', { resumeText: savedResume, jobDescription: jd, modelId: currentModel });
            const data = await res.json();
            if (data.error) throw new Error(data.error);
            showResult('analyzeResult', 'analyzeResultText', data.result);
        } catch (err) {
            showStatus('jdStatus', `✗ ${err.message}`, 'error');
        } finally {
            hideLoading();
        }
    });
}

// ── Cover Letter tab ──────────────────────────────────────────────────────────

function setupCoverLetterTab() {
    document.getElementById('generateClBtn').addEventListener('click', async () => {
        if (!savedResume) { alert('Save your resume first (Resume tab).'); return; }
        if (!currentJD)   { alert('Extract a job description in the Analyze tab first.'); return; }

        const companyName = document.getElementById('companyName').value.trim();
        showLoading('Writing cover letter...');

        try {
            const res  = await apiFetch('/cover-letter', { resumeText: savedResume, jobDescription: currentJD, companyName, modelId: currentModel });
            const data = await res.json();
            if (data.error) throw new Error(data.error);
            showResult('clResult', 'clResultText', data.result);
        } catch (err) {
            alert(`Cover letter generation failed: ${err.message}`);
        } finally {
            hideLoading();
        }
    });
}

// ── Bullets tab ───────────────────────────────────────────────────────────────

function setupBulletsTab() {
    document.getElementById('rewriteBtn').addEventListener('click', async () => {
        const bullets = document.getElementById('bulletsText').value.trim();
        if (!currentJD) { alert('Extract a job description in the Analyze tab first.'); return; }
        if (!bullets)   { alert('Paste the resume bullets you want to rewrite.'); return; }

        showLoading('Rewriting bullets...');

        try {
            const res  = await apiFetch('/rewrite-bullets', { resumeText: savedResume, jobDescription: currentJD, bullets, modelId: currentModel });
            const data = await res.json();
            if (data.error) throw new Error(data.error);
            showResult('bulletsResult', 'bulletsResultText', data.result);
        } catch (err) {
            alert(`Bullet rewrite failed: ${err.message}`);
        } finally {
            hideLoading();
        }
    });
}

// ── Interview tab ─────────────────────────────────────────────────────────────

function setupInterviewTab() {
    document.getElementById('interviewBtn').addEventListener('click', async () => {
        if (!currentJD) { alert('Extract a job description in the Analyze tab first.'); return; }

        showLoading('Generating interview questions...');

        try {
            const res  = await apiFetch('/interview-questions', { resumeText: savedResume, jobDescription: currentJD, modelId: currentModel });
            const data = await res.json();
            if (data.error) throw new Error(data.error);
            showResult('interviewResult', 'interviewResultText', data.result);
        } catch (err) {
            alert(`Interview question generation failed: ${err.message}`);
        } finally {
            hideLoading();
        }
    });
}

// ── Tracker tab ───────────────────────────────────────────────────────────────

const STATUS_CYCLE = ['saved', 'applied', 'interview', 'offer', 'rejected'];

function setupTrackerTab() {
    document.getElementById('trackerList').addEventListener('click', async (e) => {
        const el = e.target.closest('[data-action]');
        if (!el) return;
        const index = parseInt(el.dataset.index, 10);
        if (el.dataset.action === 'cycle-status') await cycleJobStatus(index);
        if (el.dataset.action === 'delete-job')   await deleteJob(index);
    });

    document.getElementById('saveJobBtn').addEventListener('click', async () => {
        if (!currentJD) { alert('No job description to save. Go to the Analyze tab first.'); return; }

        const title   = prompt('Job title?',    'Unknown Role');
        if (title === null) return;
        const company = prompt('Company name?', 'Unknown Company');
        if (company === null) return;

        const data = await chrome.storage.local.get('trackerJobs');
        const jobs = data.trackerJobs || [];
        jobs.unshift({
            id:      Date.now(),
            title:   title.trim()   || 'Unknown Role',
            company: company.trim() || 'Unknown Company',
            jd:      currentJD,
            status:  'saved',
            savedAt: Date.now(),
        });

        await chrome.storage.local.set({ trackerJobs: jobs });
        renderTracker(jobs);
    });
}

async function loadTracker() {
    const data = await chrome.storage.local.get('trackerJobs');
    renderTracker(data.trackerJobs || []);
}

function renderTracker(jobs) {
    const list = document.getElementById('trackerList');

    if (!jobs.length) {
        list.innerHTML = '<p class="empty-state">No saved applications yet.<br>Analyze a job and save it here.</p>';
        return;
    }

    list.innerHTML = jobs.map((job, i) => `
        <div class="tracker-item">
            <div class="tracker-item-title">${esc(job.title)}</div>
            <div class="tracker-item-meta">
                <span>${esc(job.company)}</span>
                <span>·</span>
                <span>${new Date(job.savedAt).toLocaleDateString()}</span>
            </div>
            <div class="tracker-item-actions">
                <span class="status-badge ${esc(job.status)}" title="Click to advance status"
                      data-action="cycle-status" data-index="${i}">${esc(job.status)}</span>
                <button class="btn-ghost tracker-btn-sm" data-action="delete-job" data-index="${i}">Remove</button>
            </div>
        </div>
    `).join('');
}

async function cycleJobStatus(index) {
    const data = await chrome.storage.local.get('trackerJobs');
    const jobs = data.trackerJobs || [];
    if (!jobs[index]) return;
    const current = jobs[index].status;
    jobs[index].status = STATUS_CYCLE[(STATUS_CYCLE.indexOf(current) + 1) % STATUS_CYCLE.length];
    await chrome.storage.local.set({ trackerJobs: jobs });
    renderTracker(jobs);
}

async function deleteJob(index) {
    if (!confirm('Remove this application from the tracker?')) return;
    const data = await chrome.storage.local.get('trackerJobs');
    const jobs = data.trackerJobs || [];
    jobs.splice(index, 1);
    await chrome.storage.local.set({ trackerJobs: jobs });
    renderTracker(jobs);
}

// ── UI helpers ────────────────────────────────────────────────────────────────

function showLoading(msg) {
    document.getElementById('loadingMsg').textContent = msg || 'Working...';
    document.getElementById('loadingOverlay').classList.remove('hidden');
}

function hideLoading() {
    document.getElementById('loadingOverlay').classList.add('hidden');
}

function showStatus(id, msg, type) {
    const el = document.getElementById(id);
    if (!el) return;
    el.className = `status-msg${type ? ' ' + type : ''}`;
    el.innerHTML = '';
    if (!msg) return;

    const text = document.createElement('span');
    text.textContent = msg;
    el.appendChild(text);

    const closeBtn = document.createElement('button');
    closeBtn.className = 'status-close';
    closeBtn.textContent = '×';
    closeBtn.setAttribute('aria-label', 'Dismiss');
    closeBtn.addEventListener('click', () => {
        el.innerHTML = '';
        el.className = 'status-msg';
    });
    el.appendChild(closeBtn);
}

function showResult(boxId, textId, content) {
    const box    = document.getElementById(boxId);
    const textEl = document.getElementById(textId);
    if (!box || !textEl) return;
    textEl.textContent = content;
    box.classList.remove('hidden');
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function copyResult(textId) {
    const textEl = document.getElementById(textId);
    if (!textEl) return;
    navigator.clipboard.writeText(textEl.textContent).then(() => {
        const btn = textEl.closest('.result-box')?.querySelector('.btn-copy');
        if (btn) {
            btn.textContent = '✓ Copied';
            setTimeout(() => { btn.textContent = 'Copy'; }, 1800);
        }
    });
}

// ── Shared fetch wrapper ──────────────────────────────────────────────────────

function apiFetch(path, body) {
    return fetch(`${BACKEND}${path}`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(body),
    });
}

// ── Security: HTML escape ─────────────────────────────────────────────────────

function esc(str) {
    return String(str)
        .replace(/&/g,  '&amp;')
        .replace(/</g,  '&lt;')
        .replace(/>/g,  '&gt;')
        .replace(/"/g,  '&quot;')
        .replace(/'/g,  '&#39;');
}