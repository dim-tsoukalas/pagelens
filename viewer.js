import * as pdfjsLib from './vendor/pdfjs/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = './vendor/pdfjs/pdf.worker.min.mjs';

const statusEl = document.getElementById('status');
const pageLabelEl = document.getElementById('pageLabel');
const prevBtn = document.getElementById('prev');
const nextBtn = document.getElementById('next');
const stageEl = document.getElementById('stage');
const emptyEl = document.getElementById('empty');
const wrapEl = document.getElementById('wrap');
const canvas = document.getElementById('canvas');
const highlightsEl = document.getElementById('highlights');

let pdfDoc = null;
let currentPage = 1;
let matchResult = null;
let renderSeq = 0;

async function renderPage(num) {
  if (!pdfDoc) return;
  const seq = ++renderSeq;
  currentPage = Math.max(1, Math.min(pdfDoc.numPages, num));
  prevBtn.disabled = currentPage <= 1;
  nextBtn.disabled = currentPage >= pdfDoc.numPages;
  pageLabelEl.textContent = `${currentPage} / ${pdfDoc.numPages}`;

  const page = await pdfDoc.getPage(currentPage);
  if (seq !== renderSeq) return;

  const baseViewport = page.getViewport({ scale: 1 });
  const targetWidth = Math.max(320, stageEl.clientWidth - 28);
  const scale = targetWidth / baseViewport.width;
  const viewport = page.getViewport({ scale });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.width = Math.floor(viewport.width * dpr);
  canvas.height = Math.floor(viewport.height * dpr);
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;
  wrapEl.style.width = `${Math.floor(viewport.width)}px`;
  wrapEl.style.height = `${Math.floor(viewport.height)}px`;

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  await page.render({ canvasContext: ctx, viewport }).promise;
  if (seq !== renderSeq) return;

  emptyEl.hidden = true;
  wrapEl.hidden = false;

  // Draw highlight boxes only on the matched page.
  highlightsEl.textContent = '';
  if (matchResult && matchResult.page === currentPage && matchResult.rects.length) {
    let firstBox = null;
    for (const r of matchResult.rects) {
      const div = document.createElement('div');
      div.className = 'hl';
      div.style.left = `${(r.x * 100).toFixed(3)}%`;
      div.style.top = `${(r.y * 100).toFixed(3)}%`;
      div.style.width = `${(r.w * 100).toFixed(3)}%`;
      div.style.height = `${(r.h * 100).toFixed(3)}%`;
      highlightsEl.append(div);
      if (!firstBox) firstBox = div;
    }
    if (firstBox) {
      firstBox.scrollIntoView({ block: 'center', behavior: 'instant' });
    }
  } else {
    stageEl.scrollTop = 0;
  }
}

async function loadPdf(bytes, quote, label) {
  statusEl.textContent = `Indexing ${label || 'PDF'}…`;
  emptyEl.textContent = 'Locating cited passage in PDF…';
  emptyEl.hidden = false;
  wrapEl.hidden = true;

  try {
    pdfDoc = await pdfjsLib.getDocument({ data: new Uint8Array(bytes) }).promise;
    const pageIndices = [];
    for (let i = 1; i <= pdfDoc.numPages; i++) {
      const p = await pdfDoc.getPage(i);
      const vp = p.getViewport({ scale: 1 });
      const tc = await p.getTextContent();
      pageIndices.push(PageLensPdf.buildPageIndex(i, tc.items, vp, pdfjsLib.Util.transform));
    }

    matchResult = PageLensPdf.matchQuote(pageIndices, quote);
    const startPage = matchResult ? matchResult.page : 1;

    if (matchResult) {
      const pct = Math.round(matchResult.score * 100);
      statusEl.textContent = matchResult.method === 'exact'
        ? `Matched on PDF page ${matchResult.page} of ${pdfDoc.numPages}`
        : `Matched on PDF page ${matchResult.page} of ${pdfDoc.numPages} (${pct}% anchor match)`;
    } else {
      statusEl.textContent = `Opened PDF (${pdfDoc.numPages} pages) · passage not uniquely matched`;
    }

    window.parent.postMessage({
      type: 'pagelens-pdf-result',
      page: matchResult?.page ?? null,
      totalPages: pdfDoc.numPages,
      method: matchResult?.method ?? 'none',
      score: matchResult?.score ?? 0,
      rectCount: matchResult?.rects?.length ?? 0
    }, '*');

    await renderPage(startPage);
  } catch (err) {
    statusEl.textContent = 'Could not render PDF';
    emptyEl.textContent = `Error: ${err.message}`;
    emptyEl.hidden = false;
    wrapEl.hidden = true;
    window.parent.postMessage({ type: 'pagelens-pdf-error', error: err.message }, '*');
  }
}

prevBtn.onclick = () => renderPage(currentPage - 1);
nextBtn.onclick = () => renderPage(currentPage + 1);

window.addEventListener('message', event => {
  const msg = event.data;
  if (msg?.type === 'pagelens-load-pdf' && msg.bytes) {
    loadPdf(msg.bytes, msg.quote || '', msg.label || '');
  }
});

// Tell parent content script the iframe is ready to receive PDF bytes.
window.parent.postMessage({ type: 'pagelens-viewer-ready' }, '*');
