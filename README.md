# PageLens

Trace NotebookLM citations directly to the original PDF page, verify numbers, copy BibTeX, and open source papers—entirely inside Chrome with no backend server.

## Features

- **Floating Evidence Card:** Click any numbered citation in NotebookLM (`notebooklm.google.com` or `notebook.google.com`) to inspect the supporting passage immediately without losing your place in the chat. Close with `Esc`.
- **Original PDF Viewer & Highlighting:** Renders the exact matching PDF page with yellow highlight overlays using Apache-2.0 **PDF.js**:
  - Automatically loads open-access **arXiv** PDFs.
  - Optional **Link PDF Folder** button lets you select a local folder (e.g., your `papers/` or Zotero `storage/` directory) once via Chrome's File System Access API to highlight paywalled IEEE, Elsevier, or Springer PDFs locally without uploading anything.
- **1-Click Academic Actions:** Automatically extracts front-matter DOIs, arXiv IDs, and Elsevier PIIs to fetch official metadata via Crossref and OpenAlex—giving you **Copy BibTeX**, **Open OA PDF**, and **Open Paper (DOI)**.
- **Numeric Claim Check:** Compares numbers and units in the AI sentence against the cited passage (`✓` found vs. `?` not literally present).
- **Rule-Based Page Fallback:** When no PDF is linked or open-access, estimates the page from reliable repeated or alternating running headers (and abstains when headers are absent).

## Install Locally (Chrome)

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select this directory (the folder containing `manifest.json`).
3. Refresh your NotebookLM tab and click any citation number.

Tip: Click the small `PAGELENS / SOURCE EVIDENCE` header inside the popup to toggle developer diagnostics and JSON export.

## Architecture

- `manifest.json` — Chrome Manifest V3 config with minimal host permissions (`api.crossref.org`, `api.openalex.org`, `export.arxiv.org`, `arxiv.org`).
- `engine.js` — Pure functions for normalization, multi-block passage matching, running-header page detection, identifier extraction, numeric comparison, and BibTeX formatting.
- `content.js` — Non-destructive NotebookLM click listener, sentence-scoped context capture, Shadow DOM floating modal, and optional local IndexedDB folder handle lookup.
- `worker.js` — MV3 service worker for cached Crossref/OpenAlex/arXiv lookups and arXiv PDF fetching.
- `pdf_matcher.js` — Pure two-pass de-hyphenated passage-to-PDF-bounding-box matcher.
- `viewer.html`, `viewer.js`, `vendor/pdfjs/` — Sandboxed extension PDF.js canvas renderer and yellow highlight overlay.
- `demo.html`, `demo.js`, `test.cjs` — Offline demo fixture and unit tests.

## Privacy

PageLens runs locally in your browser, has no backend server, and never sends your document text or private files over the network. See [PRIVACY.md](PRIVACY.md) for details.
