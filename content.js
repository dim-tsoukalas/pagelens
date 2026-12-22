(() => {
  // Site-dependent selectors live here. Inspect these first when Google changes its UI.
  const selectors = {
    marker: 'button.citation-marker,button[data-citation]',
    viewer: 'source-viewer',
    block: '.paragraph',
    excerpt: '.citation-tooltip-text,[data-citation-text]',
    active: 'mark,[class*="highlighted-text"],[class*="highlighted-span"]',
    virtual: 'cdk-virtual-scroll-viewport,[class*="virtual-scroll"]'
  };

  const visible = el => el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const first = (root, sel) => [...root.querySelectorAll(sel)].find(visible);
  const allVisible = (root, sel) => [...root.querySelectorAll(sel)].filter(visible);
  const normFile = s => String(s || '').toLowerCase().replace(/^\d+\s*[:·-]\s*/, '').replace(/[^a-z0-9]/g, '');

  let popup = null;
  let request = 0;

  function close() {
    popup?.remove();
    popup = null;
    request++;
  }

  // --- Optional Local PDF Folder Storage (IndexedDB, 100% local in browser) ---
  function openHandleDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('IndexedDB unavailable'));
      const req = indexedDB.open('pagelens-local-pdfs', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('handles');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function getSavedFolder() {
    try {
      const db = await openHandleDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('handles', 'readonly');
        const req = tx.objectStore('handles').get('pdf-folder');
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    } catch (_) {
      return null;
    }
  }

  async function saveFolder(handle) {
    const db = await openHandleDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('handles', 'readwrite');
      tx.objectStore('handles').put(handle, 'pdf-folder');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function scanDirForPdf(dirHandle, targetRaw, targetNorm, idTokens, depth = 0) {
    if (depth > 2) return null;
    const subdirs = [];
    for await (const entry of dirHandle.values()) {
      if (entry.kind === 'file' && entry.name.toLowerCase().endsWith('.pdf')) {
        const nameLower = entry.name.toLowerCase();
        const nameNorm = normFile(entry.name);
        if ((targetRaw && nameLower === targetRaw)
          || (targetNorm && nameNorm === targetNorm)
          || idTokens.some(tok => nameNorm.includes(tok))) {
          return entry;
        }
      } else if (entry.kind === 'directory' && depth < 2) {
        subdirs.push(entry);
      }
    }
    for (const sub of subdirs) {
      const found = await scanDirForPdf(sub, targetRaw, targetNorm, idTokens, depth + 1);
      if (found) return found;
    }
    return null;
  }

  async function findLocalPdf(dirHandle, sourceLabel, identifiers, requestPerm = false) {
    if (!dirHandle) return { status: 'no-folder' };
    let perm = await dirHandle.queryPermission({ mode: 'read' });
    if (perm !== 'granted') {
      if (!requestPerm) return { status: 'needs-permission', folderName: dirHandle.name };
      perm = await dirHandle.requestPermission({ mode: 'read' });
      if (perm !== 'granted') return { status: 'denied', folderName: dirHandle.name };
    }
    const cleanSource = String(sourceLabel || '').replace(/^\d+\s*[:·-]\s*/, '').trim();
    const targetRaw = cleanSource.toLowerCase().endsWith('.pdf') ? cleanSource.toLowerCase() : '';
    const targetNorm = normFile(cleanSource);
    const idTokens = [
      ...(identifiers?.piis || []),
      ...(identifiers?.arxivIds || []).map(id => id.replace(/v\d+$/i, ''))
    ].map(normFile).filter(t => t.length >= 8);

    const fileHandle = await scanDirForPdf(dirHandle, targetRaw, targetNorm, idTokens);
    if (!fileHandle) return { status: 'not-found', folderName: dirHandle.name };
    const file = await fileHandle.getFile();
    return { status: 'found', file, name: fileHandle.name, folderName: dirHandle.name };
  }

  function base64ToArrayBuffer(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  function extractAiContext(button) {
    if (!button) return '';
    const container = button.closest('p,li,section,blockquote,[class*="message"],[class*="response"]') || button.parentElement;
    if (!container) return '';
    try {
      const range = document.createRange();
      range.setStart(container, 0);
      range.setEndBefore(button);
      const before = range.toString()
        .replace(/^Thoughts\s*expand_more\s*/i, '')
        .replace(/\s+/g, ' ')
        .trim();
      const sentence = before.split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/).pop() || before;
      return sentence.slice(-300).trim();
    } catch (_) {
      return (container.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 300);
    }
  }

  function collectDiagnostics(viewer, blocks, meta) {
    const scrollEl = viewer?.closest('[class*="scroll"],cdk-virtual-scroll-viewport') || viewer;
    const scrollHeight = scrollEl?.scrollHeight || 0;
    const clientHeight = scrollEl?.clientHeight || 0;
    const hasVirtualNode = Boolean(
      viewer && (viewer.matches(selectors.virtual) || viewer.closest(selectors.virtual) || viewer.querySelector(selectors.virtual))
    );
    const activeNodes = viewer ? allVisible(viewer, selectors.active) : [];
    const virtualScrollSuspected = hasVirtualNode || (blocks.length > 0 && blocks.length < 40 && scrollHeight > 12000);
    return {
      host: location.hostname || 'local-file',
      captureLatencyMs: meta.captureLatencyMs ?? 0,
      pollTicks: meta.ticks ?? 0,
      viewerFound: Boolean(viewer),
      blockCount: blocks.length,
      totalChars: blocks.reduce((sum, b) => sum + b.length, 0),
      activeHighlightCount: activeNodes.length,
      virtualScrollSuspected,
      virtualNodeFound: hasVirtualNode,
      scrollHeight,
      clientHeight,
      selectorsMatched: {
        viewer: Boolean(viewer),
        blocks: blocks.length > 0,
        activeHighlight: activeNodes.length > 0,
        excerptTooltip: meta.quoteSource === 'hover-tooltip' || meta.quoteSource === 'click-tooltip'
      }
    };
  }

  function buildSnapshot(quote, source, blocks, analysis, meta, diagnostics, numbers) {
    return {
      schemaVersion: 'e1-0.2',
      capturedAt: new Date().toISOString(),
      citation: {
        number: meta.citationNumber || '',
        sourceLabel: source || '',
        aiContext: meta.aiContext || '',
        quote: quote || '',
        quoteSource: meta.quoteSource || 'none'
      },
      diagnostics,
      analysis: {
        page: analysis.page,
        endPage: analysis.endPage,
        headerMode: analysis.headerMode,
        page1Inferred: analysis.page1Inferred,
        headerCount: analysis.headers.length,
        headerIndices: analysis.headers,
        matchMode: analysis.matchMode,
        matchStartIndex: analysis.index,
        matchEndIndex: analysis.endIndex,
        hitCount: analysis.hits.length,
        identifiers: analysis.identifiers,
        numbers
      },
      document: {
        blockCount: blocks.length,
        blocks: blocks.map((text, id) => ({ id, text }))
      }
    };
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) { /* Fallback below for file:// or restricted contexts */ }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }

  function show(quote, source, blocks, meta, viewer) {
    close();
    const modalId = request;
    const r = PageLens.analyze(blocks, quote, source);
    const matchedText = r.index >= 0
      ? blocks.slice(r.index, r.endIndex + 1).join(' ')
      : quote;
    const numbers = PageLens.compareNumbers(meta.aiContext, matchedText, meta.citationNumber);
    const diagnostics = collectDiagnostics(viewer, blocks, meta);
    const snapshot = buildSnapshot(quote, source, blocks, r, meta, diagnostics, numbers);
    console.debug('[PageLens E1]', snapshot);

    popup = document.createElement('div');
    popup.style.cssText = 'all:initial;position:fixed;inset:0;display:grid;place-items:center;z-index:2147483647;background:#07232c66';
    const root = popup.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
    section{font:15px/1.55 system-ui;background:#fff;color:#153538;width:min(820px,92vw);max-height:88vh;overflow:auto;padding:22px 24px;border-radius:18px;box-shadow:0 12px 60px #102f3844;overflow-wrap:anywhere}
    button.close{float:right;border:0;border-radius:50%;background:#eef4f1;color:#154845;height:32px;width:32px;font-size:22px;cursor:pointer}
    small{color:#006557;font:bold 12px system-ui;letter-spacing:1px}
    h2{font:600 22px system-ui;margin:8px 0 4px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
    .badge{font:600 11px system-ui;padding:2px 8px;border-radius:999px;background:#e2f5ec;color:#0f5c3d;letter-spacing:.3px}
    .source-line{color:#496567;font:13px/1.45 system-ui;margin:0 0 10px}
    .paper-bar{background:#f3f8f6;border:1px solid #d6e4e0;border-radius:12px;padding:10px 14px;margin:0 0 12px;font:13px/1.45 system-ui}
    .paper-title{font-weight:600;color:#12383a;margin-bottom:2px}
    .paper-meta{color:#496567;font-size:12px}
    .paper-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;align-items:center}
    .num-bar{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:0 0 10px;font:12px system-ui;color:#496567}
    .pill{padding:2px 8px;border-radius:999px;font:600 12px system-ui}
    .pill.ok{background:#e2f5ec;color:#0f5c3d}
    .pill.warn{background:#fff1d6;color:#7a4b00}
    .tabs{display:flex;gap:6px;margin:0 0 10px}
    .tab{border:1px solid #c4d6d3;background:#f4f8f7;color:#154845;border-radius:8px;padding:4px 12px;font:600 12px system-ui;cursor:pointer}
    .tab.active{background:#006859;border-color:#006859;color:#fff}
    .pdf-frame{width:100%;height:56vh;border:1px solid #d6e0df;border-radius:12px;background:#eef3f2;display:block}
    .text-pane{max-height:52vh;overflow:auto;padding-right:4px}
    p{margin:10px 0}
    article{font:16px/1.6 Georgia,serif;padding:12px 16px;margin:8px 0;background:#fff3b7;border-left:3px solid #e5ae38}
    footer{border-top:1px solid #d6e0df;padding-top:10px;margin-top:14px;color:#496567;font:13px/1.55 system-ui}
    .actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
    .btn,a.btn{display:inline-block;text-decoration:none;border:1px solid #c4d6d3;background:#f4f8f7;color:#154845;border-radius:8px;padding:5px 10px;font:600 12px system-ui;cursor:pointer}
    .btn.primary,a.btn.primary{background:#006859;border-color:#006859;color:#fff}
    .btn.primary:hover,a.btn.primary:hover{background:#0d4d44}
    .btn:hover,a.btn:hover{background:#e4efec}
    pre{background:#f4f7f7;color:#1a373a;padding:10px 12px;border-radius:8px;font:12px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace;overflow:auto;max-height:180px;margin:10px 0 0;white-space:pre-wrap}`;

    const box = document.createElement('section');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Citation preview');
    root.append(style, box);

    function add(tag, text, cls, parent = box) {
      const el = document.createElement(tag);
      el.textContent = text;
      if (cls) el.className = cls;
      parent.append(el);
      return el;
    }

    const x = add('button', '×', 'close');
    x.setAttribute('aria-label', 'Close');
    x.onclick = close;

    const brand = add('small', 'PAGELENS   /   SOURCE EVIDENCE');
    brand.style.cursor = 'pointer';
    brand.title = 'Click to toggle developer diagnostics';
    const headingText = r.page
      ? (r.endPage && r.endPage !== r.page ? `Estimated pages ${r.page}–${r.endPage}` : `Estimated page ${r.page}`)
      : 'Source passage';
    const headingEl = add('h2', headingText);
    add('div', source, 'source-line');

    const isExtension = typeof chrome !== 'undefined' && Boolean(chrome.runtime?.sendMessage && chrome.runtime?.getURL);
    const hasId = Boolean(
      r.identifiers.dois.length || r.identifiers.piis.length || r.identifiers.arxivIds.length
    );

    // Paper metadata + actions bar (Crossref BibTeX, Open DOI, OA PDF, Local PDF Folder).
    const paperBar = add('div', '', 'paper-bar');
    const paperTitleSlot = add('div', '', '', paperBar);
    const paperActionsRow = add('div', '', 'paper-actions', paperBar);

    // Numeric check pills (AI sentence vs. cited passage).
    if (numbers.matched.length || numbers.unmatched.length) {
      const numBar = add('div', '', 'num-bar');
      add('span', 'Numbers in claim:', '', numBar);
      numbers.matched.forEach(n => {
        const pill = add('span', `✓ ${n}`, 'pill ok', numBar);
        pill.title = 'Found in cited passage';
      });
      numbers.unmatched.forEach(n => {
        const pill = add('span', `? ${n}`, 'pill warn', numBar);
        pill.title = 'Not literally in cited passage (may be derived or from another citation)';
      });
    }

    // View mode tabs (hidden until a real PDF is loaded).
    const tabsBar = add('div', '', 'tabs');
    tabsBar.hidden = true;
    const pdfTabBtn = add('button', 'Original PDF', 'tab active', tabsBar);
    const textTabBtn = add('button', 'Extracted Text', 'tab', tabsBar);

    const pdfSlot = add('div', '');
    pdfSlot.hidden = true;

    const textPane = add('div', '', 'text-pane');
    if (r.index >= 0) {
      const start = r.page ? r.headers[r.page - 1] : Math.max(0, r.index - 1);
      const endPageIdx = r.endPage || r.page;
      const end = endPageIdx ? (r.headers[endPageIdx] ?? blocks.length) : Math.min(blocks.length, r.endIndex + 2);
      for (let i = start; i < end; i++) {
        const isHit = i >= r.index && i <= r.endIndex;
        add(isHit ? 'article' : 'p', blocks[i], '', textPane);
      }
    } else {
      add('article', quote || 'No excerpt detected. Select a passage in the source and press Alt + Shift + L.', '', textPane);
    }

    function setTab(mode) {
      const showPdf = mode === 'pdf';
      pdfSlot.hidden = !showPdf;
      textPane.hidden = showPdf;
      pdfTabBtn.classList.toggle('active', showPdf);
      textTabBtn.classList.toggle('active', !showPdf);
    }
    pdfTabBtn.onclick = () => setTab('pdf');
    textTabBtn.onclick = () => setTab('text');

    let pdfMounted = false;
    function mountPdfBuffer(arrayBuffer, label, sourceTag) {
      if (pdfMounted || !isExtension || request !== modalId || !popup) return;
      pdfMounted = true;
      tabsBar.hidden = false;
      setTab('pdf');

      const iframe = document.createElement('iframe');
      iframe.className = 'pdf-frame';
      iframe.src = chrome.runtime.getURL('viewer.html');
      pdfSlot.textContent = '';
      pdfSlot.append(iframe);

      const onMsg = event => {
        if (event.source !== iframe.contentWindow) return;
        const msg = event.data;
        if (msg?.type === 'pagelens-viewer-ready') {
          iframe.contentWindow.postMessage(
            { type: 'pagelens-load-pdf', bytes: arrayBuffer, quote: quote || matchedText, label },
            '*',
            [arrayBuffer]
          );
        } else if (msg?.type === 'pagelens-pdf-result') {
          window.removeEventListener('message', onMsg);
          if (request !== modalId || !popup) return;
          if (msg.page) {
            headingEl.textContent = `PDF page ${msg.page} / ${msg.totalPages}`;
            add('span', sourceTag === 'local' ? 'Verified Local PDF' : 'Open Access PDF', 'badge', headingEl);
          }
        } else if (msg?.type === 'pagelens-pdf-error') {
          window.removeEventListener('message', onMsg);
        }
      };
      window.addEventListener('message', onMsg);
    }

    // Local PDF folder button (always optional, 100% private local read).
    const folderBtn = isExtension && typeof window.showDirectoryPicker === 'function'
      ? add('button', 'Link PDF Folder', 'btn', paperActionsRow)
      : null;

    async function tryOpenLocalPdf(handle, requestPerm) {
      const res = await findLocalPdf(handle, source, r.identifiers, requestPerm);
      if (request !== modalId || !popup) return false;
      if (res.status === 'found') {
        if (folderBtn) folderBtn.textContent = `Folder: ${res.folderName}`;
        const buf = await res.file.arrayBuffer();
        mountPdfBuffer(buf, res.name, 'local');
        return true;
      }
      if (res.status === 'needs-permission' && folderBtn) {
        folderBtn.textContent = `Unlock "${res.folderName}" PDFs`;
      } else if (res.status === 'not-found' && folderBtn) {
        folderBtn.textContent = `Change PDF Folder (${res.folderName})`;
      }
      return false;
    }

    if (folderBtn) {
      folderBtn.onclick = async () => {
        try {
          const saved = await getSavedFolder();
          if (saved) {
            const perm = await saved.queryPermission({ mode: 'read' });
            if (perm !== 'granted') {
              const opened = await tryOpenLocalPdf(saved, true);
              if (opened) return;
            }
          }
          const picked = await window.showDirectoryPicker({ mode: 'read' });
          await saveFolder(picked);
          const opened = await tryOpenLocalPdf(picked, true);
          if (!opened) {
            folderBtn.textContent = `Not found in "${picked.name}" · Change`;
          }
        } catch (_) { /* User cancelled picker */ }
      };
    }

    // Kick off automatic local folder match (if already linked) + online metadata/OA check.
    if (isExtension) {
      (async () => {
        const saved = await getSavedFolder();
        if (saved) await tryOpenLocalPdf(saved, false);
      })();

      if (hasId) {
        const loadingMeta = add('div', 'Looking up paper metadata…', 'paper-meta', paperTitleSlot);
        chrome.runtime.sendMessage({ type: 'lookup-paper', identifiers: r.identifiers }, res => {
          if (request !== modalId || !popup) return;
          loadingMeta.remove();
          const paper = res?.ok ? res.paper : null;
          if (!paper) {
            const fallbackUrl = r.identifiers.dois[0]
              ? `https://doi.org/${r.identifiers.dois[0]}`
              : r.identifiers.arxivIds[0] ? `https://arxiv.org/abs/${r.identifiers.arxivIds[0]}` : '';
            if (fallbackUrl) {
              const link = add('a', 'Open Paper (DOI)', 'btn primary', paperActionsRow);
              link.href = fallbackUrl;
              link.target = '_blank';
              link.rel = 'noopener';
            }
            return;
          }

          if (paper.title) add('div', paper.title, 'paper-title', paperTitleSlot);
          const metaBits = [
            paper.authorsShort,
            paper.year ? `(${paper.year})` : '',
            paper.venue,
            paper.pages ? `pp. ${paper.pages}` : ''
          ].filter(Boolean).join(' · ');
          if (metaBits) add('div', metaBits, 'paper-meta', paperTitleSlot);

          if (paper.oaPdfUrl) {
            const label = paper.oaVersion && paper.oaVersion !== 'publishedVersion'
              ? 'Open OA PDF (Preprint)'
              : 'Open OA PDF';
            const pdfLink = add('a', label, 'btn primary', paperActionsRow);
            pdfLink.href = paper.oaPdfUrl;
            pdfLink.target = '_blank';
            pdfLink.rel = 'noopener';

            // Auto-render arXiv OA PDF directly inside the floating viewer if no local PDF mounted.
            if (!pdfMounted && paper.oaPdfUrl.startsWith('https://arxiv.org/pdf/')) {
              chrome.runtime.sendMessage({ type: 'fetch-pdf', url: paper.oaPdfUrl }, pdfRes => {
                if (pdfRes?.ok && pdfRes.base64 && !pdfMounted) {
                  mountPdfBuffer(base64ToArrayBuffer(pdfRes.base64), paper.title || 'arXiv PDF', 'oa');
                }
              });
            }
          }
          if (paper.doiUrl) {
            const doiLink = add('a', paper.oaPdfUrl ? 'Publisher (DOI)' : 'Open Paper (DOI)',
              paper.oaPdfUrl ? 'btn' : 'btn primary', paperActionsRow);
            doiLink.href = paper.doiUrl;
            doiLink.target = '_blank';
            doiLink.rel = 'noopener';
          }
          if (paper.bibtex) {
            const bibBtn = add('button', 'Copy BibTeX', 'btn', paperActionsRow);
            bibBtn.onclick = async () => {
              const ok = await copyText(paper.bibtex);
              bibBtn.textContent = ok ? 'BibTeX Copied ✓' : 'Copy failed';
              setTimeout(() => { bibBtn.textContent = 'Copy BibTeX'; }, 1600);
            };
          }
        });
      } else {
        add('div', 'No DOI/arXiv ID detected in front-matter. Link a local PDF folder to view original pages.', 'paper-meta', paperTitleSlot);
      }
    } else if (hasId) {
      const idSummary = [
        r.identifiers.dois[0] ? `DOI: ${r.identifiers.dois[0]}` : '',
        r.identifiers.piis[0] ? `Elsevier PII: ${r.identifiers.piis[0]}` : '',
        r.identifiers.arxivIds[0] ? `arXiv: ${r.identifiers.arxivIds[0]}` : ''
      ].filter(Boolean).join(' · ');
      add('div', `${idSummary} (load in Chrome for Crossref BibTeX & PDF viewer)`, 'paper-meta', paperTitleSlot);
    } else {
      paperBar.remove();
    }

    const headerNote = r.page
      ? `Estimated from ${r.headerMode === 'alternating-headers' ? 'alternating running headers' : 'repeated headers'}${r.page1Inferred ? ' (page 1 inferred)' : ''}. Check the printed page before citing.`
      : r.matchMode === 'ambiguous'
        ? 'Several passages match. Page uncertain.'
        : r.index >= 0
          ? 'No reliable running headers in extracted text.'
          : 'No unique match in the rendered source.';

    const spanNote = r.matchMode === 'multi-block' ? ` • spans ${r.endIndex - r.index + 1} paragraphs` : '';
    add('footer', `${headerNote}${spanNote}`);

    // Developer diagnostic controls (hidden by default for end users; click PAGELENS label to toggle).
    const controls = add('div', '', 'actions');
    controls.hidden = true;
    const copyBtn = add('button', 'Copy E1 JSON', 'btn', controls);
    copyBtn.onclick = async () => {
      const ok = await copyText(JSON.stringify(snapshot, null, 2));
      copyBtn.textContent = ok ? 'Copied ✓' : 'Copy failed';
      setTimeout(() => { copyBtn.textContent = 'Copy E1 JSON'; }, 1600);
    };

    const diagBtn = add('button', 'Diagnostics', 'btn', controls);
    let diagPre = null;
    diagBtn.onclick = () => {
      if (diagPre) {
        diagPre.remove();
        diagPre = null;
        diagBtn.textContent = 'Diagnostics';
        return;
      }
      const summary = {
        quoteSource: snapshot.citation.quoteSource,
        captureLatencyMs: diagnostics.captureLatencyMs,
        pollTicks: diagnostics.pollTicks,
        viewerFound: diagnostics.viewerFound,
        blockCount: diagnostics.blockCount,
        virtualScrollSuspected: diagnostics.virtualScrollSuspected,
        matchMode: r.matchMode,
        matchBlocks: r.index >= 0 ? [r.index, r.endIndex] : null,
        headerMode: r.headerMode,
        page1Inferred: r.page1Inferred,
        headerIndices: r.headers,
        identifiers: r.identifiers,
        numbers
      };
      diagPre = add('pre', JSON.stringify(summary, null, 2));
      diagBtn.textContent = 'Hide Diagnostics';
    };

    brand.onclick = () => {
      controls.hidden = !controls.hidden;
      if (controls.hidden && diagPre) {
        diagPre.remove();
        diagPre = null;
        diagBtn.textContent = 'Diagnostics';
      }
    };

    popup.onclick = e => { if (e.composedPath()[0] === popup) close(); };
    document.documentElement.append(popup);
    x.focus({ preventScroll: true });
    const hit = textPane.querySelector('article');
    if (hit) textPane.scrollTop = Math.max(0, hit.offsetTop - textPane.offsetTop - 160);
  }

  function read(quote, name, meta) {
    const viewer = first(document, selectors.viewer);
    const blocks = viewer
      ? [...viewer.querySelectorAll(selectors.block)].map(e => e.innerText.trim()).filter(Boolean)
      : [];
    show(quote, name, blocks, meta, viewer);
  }

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && popup) close();
    if (e.altKey && e.shiftKey && e.code === 'KeyL') {
      const selected = window.getSelection()?.toString().trim();
      if (selected) {
        read(selected, 'Selected text', {
          quoteSource: 'selection',
          captureLatencyMs: 0,
          ticks: 0,
          citationNumber: '',
          aiContext: ''
        });
      }
    }
  }, true);

  document.addEventListener('click', e => {
    const button = e.target.closest?.(selectors.marker);
    if (!button || e.altKey || !/^\[?\d+\]?$/.test(button.innerText.trim())) return;

    const startedAt = performance.now();
    const citationNumber = button.innerText.trim().replace(/[\[\]]/g, '');
    const name = button.getAttribute('aria-label')
      || button.querySelector('[aria-label]')?.getAttribute('aria-label')
      || ('Citation ' + citationNumber);
    const aiContext = extractAiContext(button);

    const hoverQuote = first(document, selectors.excerpt)?.innerText.trim() || '';
    const prevViewer = first(document, selectors.viewer);
    const prevHighlight = prevViewer && first(prevViewer, selectors.active);
    const prevHighlightText = prevHighlight?.innerText.trim() || '';
    const id = ++request;

    let ticks = 0;
    let lastCount = -1;
    let stableTicks = 0;

    // Allow Google's own click handler to load/scroll the source without mutating its UI.
    const timer = setInterval(() => {
      if (request !== id) { clearInterval(timer); return; }
      ticks++;

      const viewer = first(document, selectors.viewer);
      const blockCount = viewer ? viewer.querySelectorAll(selectors.block).length : 0;
      const clickTooltip = first(document, selectors.excerpt)?.innerText.trim() || '';
      const highlightEl = viewer && first(viewer, selectors.active);
      const highlightText = highlightEl?.innerText.trim() || '';
      const highlightChanged = Boolean(
        highlightEl && (highlightEl !== prevHighlight || (highlightText && highlightText !== prevHighlightText))
      );

      if (blockCount > 0 && blockCount === lastCount) stableTicks++;
      else stableTicks = 0;
      lastCount = blockCount;

      let passage = '';
      let quoteSource = 'none';
      if (hoverQuote) {
        passage = hoverQuote;
        quoteSource = 'hover-tooltip';
      } else if (clickTooltip) {
        passage = clickTooltip;
        quoteSource = 'click-tooltip';
      } else if (highlightChanged && highlightText) {
        passage = highlightText;
        quoteSource = 'viewer-highlight';
      }

      const viewerReady = Boolean(viewer && blockCount > 0);
      const ready = (viewerReady && passage && (highlightChanged || stableTicks >= 2)) || ticks >= 20;

      if (ready) {
        clearInterval(timer);
        if (!passage && highlightText) {
          passage = highlightText;
          quoteSource = 'viewer-highlight';
        }
        read(passage, name, {
          citationNumber,
          aiContext,
          quoteSource,
          ticks,
          captureLatencyMs: Math.round(performance.now() - startedAt)
        });
      }
    }, 120);
  }, true);
})();
