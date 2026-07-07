// Open the side panel when the extension icon is clicked
chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch(console.error);

// ── Message handler ───────────────────────────────────────────────────────────
// The side panel asks the service worker to inject a script into the active tab
// and extract the job description, since extension pages can't use the
// scripting API directly.

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type === 'GET_JD') {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (!tabs[0]) {
                sendResponse({ error: 'No active tab found.' });
                return;
            }

            chrome.scripting
                .executeScript({
                    target: { tabId: tabs[0].id },
                    func: extractJobDescriptionFromPage,
                })
                .then((results) => {
                    const jd = results?.[0]?.result || '';
                    sendResponse({ jd });
                })
                .catch((err) => {
                    sendResponse({ error: err.message });
                });
        });

        return true; // Keep the message channel open for the async response
    }
});

// ── Injected function (runs in the page's context) ────────────────────────────
// Must be self-contained — no references to outer scope variables.

function extractJobDescriptionFromPage() {
    const selectors = [
        // LinkedIn
        '.jobs-description__content',
        '.jobs-description',
        '[class*="job-description__container"]',

        // Indeed
        '#jobDescriptionText',
        '.jobsearch-jobDescriptionText',

        // Greenhouse
        '.job__description',
        '#content .job__description',
        '[class*="job-post__description"]',

        // Lever
        '.posting-description',
        '[class*="posting-description"]',

        // Workday
        '[data-automation-id="jobPostingDescription"]',
        '.css-cygeeu',

        // Ashby, Rippling, generic boards
        '[class*="description"]',
        '[class*="job-details"]',
        '[data-testid*="description"]',
    ];

    for (const selector of selectors) {
        try {
            const el = document.querySelector(selector);
            if (el) {
                const text = el.innerText.trim();
                if (text.length > 100) return text.slice(0, 10000);
            }
        } catch {
            // Bad selector — skip
        }
    }

    // Generic fallbacks
    const article = document.querySelector('article, [role="main"], main');
    if (article) {
        const text = article.innerText.trim();
        if (text.length > 100) return text.slice(0, 10000);
    }

    return document.body.innerText.trim().slice(0, 10000);
}
