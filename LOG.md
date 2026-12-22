# PageLens — Research & Engineering Log

> Living log of project goals, plan adjustments, architectural decisions, and experiment results.

---

## 1. Ultimate Goal & Product Vision

**Objective:** Make every NotebookLM citation automatically traceable to its original supporting evidence—**without requiring the user to upload PDFs, select local folders, or copy/paste text.**

**Target UX:**
1. Install Chrome extension.
2. Open an existing NotebookLM notebook and ask a question.
3. Click a citation.
4. Immediately inspect the original supporting passage in a floating viewer.

**Graceful Degradation Tiers:**
1. **Verified Original PDF:** Locate accessible matching PDF → verify identity & version → render and highlight exact PDF page/coordinates.
2. **Rule-Based Estimated Page:** When no PDF is accessible, detect reliable running headers/printed page numbers and label the estimate explicitly.
3. **Contextual Source Passage:** When page boundaries are unreliable, display the highlighted passage in its surrounding source context.

---

## 2. Current Baseline (Starter Codebase)

Before running live experiments, the repository already contains minimal, tested vertical slices:

| Component | File | Current Capability | Known Limitations to Address |
|---|---|---|---|
| **E1 — Citation & DOM** | `content.js` | Intercepts `button.citation-marker` clicks (non-destructive), polls `source-viewer` / `.paragraph`, renders Shadow DOM preview, supports `Alt+Shift+L` fallback. | Calls `PageLens.clean(viewer.innerText)` every 120ms tick; untested on virtualized/long docs; click-without-hover quote capture unverified. |
| **E4 — Analysis Engine** | `engine.js` | Pure JS text normalization, front-matter DOI candidate extraction, repeated-header detection, single-paragraph lookup. | `boundaries()` requires `g[0] <= 5` and identical 25-char prefix (misses missing page-1 headers & alternating odd/even headers); `analyze()` fails when quotes span multiple paragraphs. |
| **E2, E3, E5 — Research CLI** | `research/probe.py` | Read-only Google Notebook API probe (`notebooks`, `sources`), Crossref + OpenAlex DOI lookup, PyMuPDF `page.search_for()` prototype. | `search_for()` breaks on hyphenated line wraps; no Elsevier PII / arXiv / Unpaywall / title fallback yet; no version verification. |
| **Offline Fixtures & Tests** | `demo.html`, `demo.js`, `test.cjs`, `research/test_probe.py` | 6 Node engine tests + 3 Python unit tests on synthetic fixtures. | Synthetic data only—no real NotebookLM multi-publisher benchmark yet. |

---

## 3. Plan Adjustments & Rationale

To maximize learning within a 4-week, 10–15 hr/week budget (~40–60 hrs total), the initial research plan has been refined with the following changes:

| Area | Original Plan | Adjusted Plan | Why the Change |
|---|---|---|---|
| **Benchmark Dataset** | 50 papers × 10 citations = 500 verified labels upfront. | Start with **12–15 diverse papers (~100–120 citations)** across Elsevier, IEEE, arXiv, Springer, and reports; auto-align exact PDF hits with PyMuPDF and manually verify edge cases. Scale to 50 only after E1/E3 pass. | Manually labeling 500 citations takes 15–25 hours—nearly half the 4-week budget before iterating on algorithms. |
| **E1 — DOM Extraction** | Extract full source invisibly without opening NotebookLM's sidebar. | First test on 5–10 real notebooks (including 40–100p PDFs) whether `.paragraph` is virtualized and whether overlaying NotebookLM's default viewer is acceptable UX. Fix polling perf & cross-paragraph matching. | Avoiding NotebookLM's viewer entirely may require hooking fragile internal RPCs; virtual scrolling would break full-doc parsing. |
| **E2 — Google Notebook API** | 2-day exploration of API endpoints. | Time-box to a **1–2 hour spike** using existing `research/probe.py` on a real notebook; keep strictly optional. | Public Chrome Web Store OAuth verification for `notebook.readonly` adds a login wall that conflicts with zero-friction UX. |
| **E3 — Paper Discovery** | Python-only lookup via Crossref, OpenAlex, Unpaywall, arXiv. | Add **Elsevier PII** (`filter=alternative-id:...` on Crossref) and check Drive/web URLs; test **fetching OA PDFs from a Chrome MV3 service worker** early; prioritize version-drift checks (preprint vs. published). | Browser fetching faces CORS, Cloudflare/anti-bot walls, and `<all_urls>` store review limits that Python `requests` hides. |
| **E4 — Page Reconstruction** | Rule-based heuristics + ML binary classifiers (Logistic Regression, RF, CatBoost, sequence models). | Keep **rule-based and high-precision** for v1: support missing page-1 headers, alternating odd/even headers, and sequential printed page numbers. Abstain when uncertain. Defer ML classifiers. | 75% estimated accuracy isn't trustworthy for academic citation, and 50 papers will overfit publisher templates. Better ROI in E1/E3/E5. |
| **E5 — PDF Passage Matching** | Lexical + fuzzy + Transformers.js semantic retrieval in browser. | Build **word-level extraction (`get_text("words")` / PDF.js) + de-hyphenation + normalized token alignment + numerical consistency guard** first. Defer Transformers.js unless lexical alignment fails on real citations. | NotebookLM citations are extractive; mismatches are almost always hyphenation, ligatures, column wraps, or preprint drift—not pure paraphrasing. |
| **Licensing Guardrail** | PyMuPDF for experimentation, PDF.js for extension. | Keep PyMuPDF strictly confined to offline Python benchmarks; use Apache-2.0 **PDF.js** for all production/extension code. | PyMuPDF is AGPL-3.0 and unsuitable for closed-source commercial distribution without a commercial license. |

---

## 4. Target Metrics & Go/No-Go Gates

| Metric | Target |
|---|---|
| Citation click detection rate | ≥ 95% |
| Correct source identification | ≥ 98% |
| DOI / identifier extraction (when present) | ≥ 95% |
| Accessible PDF discovery (AI + telecom mix) | ≥ 60% |
| Correct publication identity among accepted matches | ≥ 99% |
| Exact page accuracy (verified matching PDF) | ≥ 95% |
| Incorrect confident page attribution | < 1% |
| Cached citation response latency | < 500 ms |

**Decision Gates:**
- **Reliable E1 + High E3 PDF recovery:** Proceed to floating PDF.js viewer + highlighting (Product A).
- **Reliable E1 + Limited E3 recovery:** Focus on high-precision rule-based headers, Drive/URL sources, and contextual verification.
- **Unreliable E1 (heavy virtualization / breaking UI):** Re-evaluate E2 API or standalone workflow before investing further in DOM scraping.

---

## 5. Immediate Next Steps (First 10–15 Hours)

- [ ] **Step 1 — E1 Live Stress Test (2–3 hrs):** Test `content.js` on 5 real notebooks (including a 40+ page PDF and multi-source notebook). Verify DOM virtualization, click-without-hover quote capture, and front-matter availability. Optimize polling in `content.js` and add cross-paragraph matching in `engine.js`.
- [ ] **Step 2 — E2 Reality Check (1–2 hrs):** Run `research/probe.py notebooks` and `sources` against one real notebook; log returned fields (`originalUrl`, Drive metadata, filenames, extracted text presence).
- [ ] **Step 3 — Lean Benchmark Creation (2–3 hrs):** Assemble 12–15 papers (Elsevier, IEEE conf/journal, arXiv, Springer, single-column report) and record ~100–120 ground-truth citations.
- [ ] **Step 4 — E3 + Lexical E5 Prototype (5–6 hrs):** Implement DOI / arXiv / Elsevier PII / title lookup + version verification + word-level hyphenation-aware PDF matching + numeric guard. Test fetching 10 discovered OA PDFs directly from a Chrome MV3 service worker.
- [ ] **Step 5 — E4 Rule-Based Upgrade (1–2 hrs):** Upgrade `engine.js` `boundaries()` to handle missing page-1 headers, alternating odd/even running headers, and printed page number sequences.

---

## 6. Chronological Log

### 2026-12-21 — Project Scope Review & Plan Refinement
- **Reviewed codebase:** Audited `manifest.json`, `content.js`, `engine.js`, `demo.html`, `demo.js`, `test.cjs`, `research/probe.py`, and `research/test_probe.py`.
- **Reviewed 4-week research proposal:** Evaluated E1–E5 technical feasibility, time budget, browser constraints, and commercial/licensing trade-offs.
- **Key decisions logged:** Shrunk initial dataset from 500 to ~100–120 citations; scoped E2 to a 1–2 hour spike; deferred ML page reconstruction (E4) and browser-side Transformers.js (E5) in favor of high-precision rules and word-level lexical + numeric alignment; added early Chrome MV3 PDF fetch/CORS validation to E3.
### 2026-12-21 — Option A Completed (E1 Diagnostics & Engine Hardening)
- **Upgraded `engine.js`:**
  - Added cross-paragraph (`multi-block`) matching with leading/trailing ellipsis stripping (`...` / `…`) and multi-page span detection (`page`–`endPage`).
  - Upgraded running-header detection (`detectPages`) to handle **missing page-1 headers** (`page1Inferred: true`) and **alternating odd/even running headers** (`headerMode: 'alternating-headers'`) by stripping leading/trailing page numbers during grouping.
  - Added `extractIdentifiers(blocks, sourceName)` for front-matter DOIs, arXiv IDs, and Elsevier PIIs (including filenames such as `1-s2.0-S1389128622004911-main.pdf`).
- **Upgraded `content.js`:**
  - Removed expensive per-tick full-document `PageLens.clean(viewer.innerText)` calls; now waits for `.paragraph` block stabilization or highlight changes before analyzing once.
  - Added structured E1 diagnostics (`quoteSource`, `captureLatencyMs`, `pollTicks`, `virtualScrollSuspected`, `blockCount`, `aiContext`, matched selectors) logged to `console.debug('[PageLens E1]', ...)`.
  - Added **Copy E1 JSON** (clipboard + `file://` fallback) and expandable **Diagnostics** toggle directly inside the floating preview modal, plus multi-block highlighting.
- **Updated tests & offline demo:** Expanded `test.cjs` (18 assertions) and added Citation 4 (cross-paragraph quote) and Elsevier PII filename label to `demo.html` / `demo.js`.
- **Verification:** Verified all 17 engine test assertions and all 4 end-to-end modal interactions in headless Chrome (`ALL_PASSED` + `E2E_OK`).
### 2026-12-21 — First Live NotebookLM Captures (E1 + E3 Reality Check)
- **Live E1 test on `notebook.google.com` (`1-s2.0-S1389128622004911-main.pdf`, Zheng et al., *Computer Networks* 219, 2022):**
  - **2/2 citations matched cleanly** (`369 ms` and `372 ms`, `3` poll ticks, `323` blocks / `76,348` chars, **no virtual scrolling**).
  - **Cross-paragraph matching validated immediately:** Citation 1 spanned **5 blocks** (`169–173`, end of Alg. 2 + Alg. 3) and Citation 2 spanned **4 blocks** (`181–184`, Alg. 4). Both would have failed under the original single-block matcher.
  - **Page estimation (VERIFIED ✅):** Detected all **14 running headers** matching the actual PDF's **14 pages** (`paper/1-s2.0-S1389128622004911-main.pdf`), and both Algorithm 3 & Algorithm 4 were verified to be on **PDF page 7** (exact match).
  - **Identifiers extracted automatically:** DOI `10.1016/j.comnet.2022.109457` (from block 19) + Elsevier PII `S1389128622004911` (from filename).
  - **Observed E1 gap (`activeHighlightCount: 0`):** Both captures succeeded via `hover-tooltip`. Need to test direct click *without hovering* to verify NotebookLM's actual active-highlight selector.
  - **Observed NotebookLM PDF extraction artifacts (critical for E5):**
    - Preserved line-wrap hyphens (`accord-ing`, `spe-cific`, `al-lows`).
    - Clipped left-margin characters in two-column blocks (e.g., blocks 67–72: `nd the end time`, `olicies`; block 127: `.2.1.`).
    - Broken math/code formatting (`MAX\nA\n\t\n\nTTEMPTS`, missing spaces between pseudocode lines, Unicode math italics).
- **Live E3 check (`research/probe.py doi 10.1016/j.comnet.2022.109457`):**
  - Crossref resolved the exact title and publication date (`2022-12`).
  - OpenAlex returned `open_access_candidates: []` (paywalled Elsevier paper)—confirming that OA-only lookup will miss closed-access telecom journals and that fallback page estimation (E4) + broader repository checks (Unpaywall/arXiv/Semantic Scholar) are both essential.
### 2026-12-21 — Second Live Paper Test (IEEE Communications Standards Magazine, 2025)
- **Live E1 test on `notebook.google.com` (`IBN-ZTSA_AI-IBN_for_Zero_Touch_Service_Automation_of_B5G_Terrestrial_and_Non-Terrestrial_Networks.pdf`, Abbas et al., IEEE, 8 pages):**
  - **2/2 citations matched cleanly** (`842 ms` / `7` ticks first open; `362 ms` / `3` ticks cached; `102` blocks / `38,161` chars, **no virtual scrolling**):
    - Citation 4: single-block match (`block 9`, verified on **actual PDF page 1**).
    - Citation 6: multi-block match (`blocks 62–65`, verified on **actual PDF page 6** — quote crossed a figure caption!).
  - **DOI extracted automatically:** `10.1109/mcomstd.2025.3568906` (from block 12).
  - **Major E4 discovery — NotebookLM stripped running footers on pages 2–8:**
    - `pdftotext` on the actual PDF shows every page has the footer `IEEE Communications Standards Magazine • June 2025` + printed pages `15..22` + IEEE Xplore license watermark.
    - NotebookLM's PDF extractor **removed all footers on pages 2–8** (only page 1's footer survived in block 18 because it merged with the copyright block).
    - Therefore `engine.js` correctly abstained (`page: null`, `headerMode: "none"`). Running-header page estimation **cannot** work on papers where NotebookLM strips headers/footers.
  - **Major E3 discovery — 0/2 telecom papers are Open Access so far:**
    - Crossref resolved both DOIs accurately, but OpenAlex and arXiv found **0 open-access PDFs** for either the Elsevier or IEEE paper (both are paywalled institutional downloads).
    - Unpaywall requires a real non-`example.com` email address (returns HTTP 422 on `@example.com`).
  - **Strategic implication:** Relying *only* on Open Access PDFs + header-based page estimation leaves a gap on paywalled IEEE/Elsevier papers whose footers NotebookLM strips. Worth evaluating **browser-session/institutional DOI access** (or an optional zero-friction local/Drive PDF link) alongside OA discovery for E3.
### 2026-12-21 — v0.5.0 Built (Crossref BibTeX, Open DOI / OA PDF, & Numeric Check)
- **Updated `manifest.json` (`0.5.0`):** Added minimal `host_permissions` limited strictly to `api.crossref.org`, `api.openalex.org`, and `export.arxiv.org` (never `<all_urls>`; only public identifiers sent, never document text).
- **Updated `engine.js`:**
  - Added `compareNumbers(claimText, sourceText, citationNumber)` to check numeric values/units in the AI sentence against the cited passage (skipping alphanumeric identifiers like `5G`/`3GPP` and citation numbers).
  - Added `formatBibtex(meta)` to generate clean `@article` / `@inproceedings` / `@misc` entries from Crossref/arXiv metadata.
- **Updated `worker.js`:** Implemented cached background paper lookup (`lookup-paper`) supporting DOI (Crossref + OpenAlex OA check), Elsevier PII (`filter=alternative-id:...`), and arXiv ID (`export.arxiv.org` + direct PDF URL).
- **Updated `content.js`:**
  - Scoped `extractAiContext()` via DOM `Range` to capture only the exact sentence immediately preceding the clicked citation button.
  - Added async paper identity bar in the floating card with title, authors, venue, printed page range, **Copy BibTeX**, **Open OA PDF** (labeled `(Preprint)` when applicable), and **Open Paper (DOI)**.
  - Added lightweight green/amber numeric check pills (`✓` found / `?` not literally in cited passage).
- **Verification:** Passed all 19 engine + mocked worker assertions and all 4 end-to-end Shadow DOM click tests in headless Chrome.
### 2026-12-21 — v0.6.0 Built (Phase 2: Real PDF Viewer, De-Hyphenated Matcher & Local PDF Folder)
- **Added official Apache-2.0 PDF.js bundle (`vendor/pdfjs/pdf.min.mjs`, `pdf.worker.min.mjs`):** Zero build step, Apache-2.0 licensed, runs inside the extension's own `viewer.html` iframe to avoid NotebookLM CSP and cross-origin Worker blocks.
- **Added `pdf_matcher.js`:** Pure two-pass passage-to-PDF-coordinates engine using an alphanumeric-only character stream (automatically ignores line-wrap hyphens like `activa- tion` / `accord-ing`, broken pseudocode spacing, and math symbols) + sliding-anchor fallback for interleaved figure captions, with column-safe horizontal box merging.
- **Benchmarked `pdf_matcher.js` on BOTH real papers in `paper/` (6 real NotebookLM citations):**
  - **6 / 6 (100% exact page match)** with bounding-box highlights:
    - Elsevier C1 (Alg 2/3): Page 7 (`exact`, 12 rects, 1 ms; 14-page index 255 ms)
    - Elsevier C2 (Alg 4): Page 7 (`exact`, 11 rects, 0 ms)
    - IEEE C4 (Intro): Page 1 (`exact`, 19 rects, 0 ms; 8-page index 191 ms)
    - IEEE C1 (Major Contribution): Page 2 (`exact`, 21 rects, 0 ms)
    - IEEE C6 (Fig 3 + interleaved Fig 4): Page 6 (`anchor`, 0.92, 11 rects, 1 ms)
    - IEEE C13 (Limitations + Fig 5): Page 7 (`anchor`, 0.97, 13 rects, 1 ms)
- **Added `viewer.html` + `viewer.js` & updated `manifest.json` (`0.6.0`), `worker.js`, `content.js`:**
  - Embedded HiDPI PDF canvas + yellow highlight overlay + Prev/Next navigation + **Original PDF / Extracted Text** tabs right inside the floating modal.
  - Added optional **Link PDF Folder** button (uses `showDirectoryPicker()` on top-level frame + IndexedDB persistence + recursive depth-2 scan for flat folders like `paper/` or Zotero `storage/`), transferring PDF bytes zero-copy via `postMessage` to `viewer.html` (100% private local read).
  - Added automatic arXiv OA PDF rendering via `worker.js` `fetch-pdf` when no local PDF is linked.
  - Stripped `"Thoughts expand_more"` prefix from Gemini AI context extraction.
- **Verification:** Passed 6/6 real-PDF matcher benchmark, 19/19 engine+worker tests, 4/4 demo E2E tests, and live `viewer.html` iframe E2E test (`canvasW: 752, canvasH: 1006, highlightDivs: 8, Page 6 of 8`).
### 2026-12-21 — v1.0.0 Chrome Web Store Release Package Ready
- **Icons:** Generated anti-aliased `icons/icon16.png`, `icons/icon48.png`, and `icons/icon128.png` matching PageLens's emerald/yellow palette and wired them into `manifest.json` (`1.0.0`, name `"PageLens"`).
- **End-user UI polish:** Hid `Copy E1 JSON` and `Diagnostics` by default in `content.js` (still 1 click away by clicking the small `PAGELENS / SOURCE EVIDENCE` header) and simplified the footer copy.
- **Docs & privacy:** Updated `README.md` for v1.0.0 and added `PRIVACY.md` for Chrome Web Store disclosure.
- **Release ZIP:** Built `pagelens-1.0.0.zip` (524 KB, 14 extension-only files—excludes `paper/`, `research/`, `LOG.md`, `test.cjs`, and `.git/`).
- **Verification:** Passed `19/19` unit/worker checks and `4/4` demo E2E checks (confirming dev controls are hidden by default and toggle open cleanly).
- **Next action:** Commit and push v1.0.0 changes to GitHub, then upload `pagelens-1.0.0.zip` to the Chrome Web Store Developer Dashboard.
