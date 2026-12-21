// Pure passage-to-PDF-coordinates matcher shared by viewer.js and browser tests.
// Works directly with PDF.js page text items and normalized [0..1] page bounding boxes.
const PageLensPdf = (() => {
  // Alphanumeric-only stream automatically ignores line-wrap hyphens ("activa- tion"),
  // whitespace differences, smart quotes, and broken math arrows/symbols.
  const normAlpha = text => String(text || '').normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '');

  function buildPageIndex(pageNumber, items, viewport, transformFn) {
    const boxes = [];
    const chunks = [];
    const charToBox = [];

    for (const item of items) {
      const str = item?.str || '';
      const norm = normAlpha(str);
      if (!norm) continue;

      const tx = transformFn(viewport.transform, item.transform);
      const fontH = Math.hypot(tx[2], tx[3]) || item.height || 10;
      const boxIdx = boxes.length;
      boxes.push({
        x: Math.max(0, tx[4] / viewport.width),
        y: Math.max(0, (tx[5] - fontH) / viewport.height),
        w: Math.max(0.002, (item.width * viewport.scale) / viewport.width),
        h: Math.max(0.005, fontH / viewport.height)
      });
      chunks.push(norm);
      for (let i = 0; i < norm.length; i++) charToBox.push(boxIdx);
    }

    return {
      pageNumber,
      stream: chunks.join(''),
      charToBox,
      boxes
    };
  }

  function mergeBoxes(rawBoxes) {
    if (!rawBoxes.length) return [];
    // Sort top-to-bottom, left-to-right (quantizing y slightly to group same-line items).
    const sorted = [...rawBoxes].sort((a, b) => (Math.abs(a.y - b.y) < 0.008 ? a.x - b.x : a.y - b.y));
    const merged = [];
    for (const b of sorted) {
      const prev = merged[merged.length - 1];
      const sameLine = prev && Math.abs(prev.y - b.y) < Math.max(prev.h, b.h) * 0.65;
      // Keep gap tight (0.022) so highlights merge words on one line without bridging across two columns.
      const closeX = prev && b.x >= prev.x - 0.01 && (b.x - (prev.x + prev.w)) < 0.022;
      if (sameLine && closeX) {
        const x1 = Math.min(prev.x, b.x);
        const y1 = Math.min(prev.y, b.y);
        const x2 = Math.max(prev.x + prev.w, b.x + b.w);
        const y2 = Math.max(prev.y + prev.h, b.y + b.h);
        prev.x = x1;
        prev.y = y1;
        prev.w = x2 - x1;
        prev.h = y2 - y1;
      } else {
        merged.push({ ...b });
      }
    }
    return merged.map(r => ({
      x: Math.max(0, r.x - 0.002),
      y: Math.max(0, r.y - 0.0015),
      w: Math.min(1, r.w + 0.004),
      h: Math.min(1, r.h + 0.003)
    }));
  }

  function boxesFromRanges(pageIdx, ranges) {
    const ids = new Set();
    for (const [start, end] of ranges) {
      for (let i = start; i < end && i < pageIdx.charToBox.length; i++) {
        ids.add(pageIdx.charToBox[i]);
      }
    }
    return mergeBoxes([...ids].map(id => pageIdx.boxes[id]));
  }

  function matchQuote(pageIndices, quote) {
    const q = normAlpha(quote);
    if (q.length < 12) return null;

    // Pass 1: exact alphanumeric substring match (fastest and highest precision).
    for (const p of pageIndices) {
      const pos = p.stream.indexOf(q);
      if (pos !== -1) {
        return {
          page: p.pageNumber,
          score: 1,
          method: 'exact',
          rects: boxesFromRanges(p, [[pos, pos + q.length]])
        };
      }
    }

    // Pass 2: sliding-anchor alignment (handles interleaved captions, clipped letters, math drift).
    const anchorLen = Math.min(24, Math.max(12, Math.floor(q.length / 3)));
    const step = Math.max(8, Math.floor((q.length - anchorLen) / 36));
    const anchors = [];
    for (let i = 0; i + anchorLen <= q.length; i += step) {
      anchors.push(q.slice(i, i + anchorLen));
    }
    if (q.length >= anchorLen && anchors[anchors.length - 1] !== q.slice(-anchorLen)) {
      anchors.push(q.slice(-anchorLen));
    }
    if (!anchors.length) return null;

    let best = null;
    for (const p of pageIndices) {
      const ranges = [];
      let hitCount = 0;
      for (const a of anchors) {
        const pos = p.stream.indexOf(a);
        if (pos !== -1) {
          hitCount++;
          ranges.push([pos, pos + a.length]);
        }
      }
      const score = hitCount / anchors.length;
      if (hitCount >= 2 && score >= 0.25 && (!best || score > best.score)) {
        best = {
          page: p.pageNumber,
          score: Number(score.toFixed(2)),
          method: 'anchor',
          rects: boxesFromRanges(p, ranges)
        };
      }
    }
    return best;
  }

  return { normAlpha, buildPageIndex, mergeBoxes, matchQuote };
})();
if (typeof module !== 'undefined') module.exports = PageLensPdf;
