// Pure functions shared by the demo, extension, worker and Node tests.
const PageLens = (() => {
  const clean = text => String(text || '').normalize('NFKC').toLowerCase()
    .replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[\s\u00ad\u200b]/gu, '');

  const stripEllipsis = text => String(text || '').trim()
    .replace(/^(?:\.{2,}|…)\s*/, '').replace(/\s*(?:\.{2,}|…)$/, '');

  function doiCandidates(blocks) {
    // Limit bibliography contamination. Always verify the candidate title.
    const front = (blocks || []).slice(0, 25).join('\n').split(/^references\s*$/im)[0];
    const ids = front.match(/10\.\d{4,9}\/[a-z0-9._;()/:+-]+/ig) || [];
    return [...new Set(ids.map(id => id.replace(/[.,;:)\]]+$/, '').toLowerCase()))];
  }

  function extractIdentifiers(blocks, sourceName) {
    const front = (blocks || []).slice(0, 25).join('\n').split(/^references\s*$/im)[0];
    const searchSpace = [sourceName || '', front].join('\n');
    const dois = doiCandidates(blocks);

    const arxivMatches = searchSpace.match(/arxiv:\s*(\d{4}\.\d{4,5}(?:v\d+)?|[a-z-]+(?:\.[a-z-]+)?\/\d{7}(?:v\d+)?)/ig) || [];
    const arxivIds = [...new Set(arxivMatches.map(m => m.replace(/^arxiv:\s*/i, '').toLowerCase()))];

    // Elsevier Publisher Item Identifier (e.g. S1389128622004911 from 1-s2.0-S1389128622004911-main.pdf)
    const piiMatches = searchSpace.match(/\bS\d{15,16}\b|\bS\d{4}[-\s]?\d{4}\(\d{2}\)\d{5}[-\s]?[\dX]\b/g) || [];
    const piis = [...new Set(piiMatches.map(m => m.replace(/[-\s()]/g, '').toUpperCase()))];

    return { dois, arxivIds, piis };
  }

  function median(nums) {
    if (!nums.length) return 0;
    const sorted = [...nums].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function headerKey(raw) {
    const trimmed = String(raw || '').trim();
    if (trimmed.length < 10 || trimmed.length > 140 || !/\d/.test(trimmed)) return '';
    // Strip leading/trailing standalone page numbers (e.g. "12  Author et al." or "Short Title  13")
    const stripped = trimmed
      .replace(/^\d{1,4}\s*(?:[•|·\-–—]\s*|\s+)/, '')
      .replace(/(?:\s*[•|·\-–—]|\s+)\s*\d{1,4}$/, '')
      .trim();
    const norm = clean(stripped);
    if (norm.length < 10) return '';
    return norm.length >= 25 ? norm.slice(0, 25) : norm;
  }

  function isValidGroup(indices, minLen) {
    return indices.length >= minLen &&
      indices.slice(1).every((v, i) => v - indices[i] >= 3);
  }

  function checkAlternating(groups) {
    if (groups.length !== 2) return null;
    const [a, b] = groups[0][0] < groups[1][0] ? groups : [groups[1], groups[0]];
    if (a.length < 2 || b.length < 2 || Math.abs(a.length - b.length) > 1) return null;
    const merged = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (i < a.length) merged.push({ idx: a[i], side: 0 });
      if (i < b.length) merged.push({ idx: b[i], side: 1 });
    }
    for (let i = 1; i < merged.length; i++) {
      if (merged[i].side === merged[i - 1].side) return null;
      if (merged[i].idx - merged[i - 1].idx < 3) return null;
    }
    return merged.map(m => m.idx);
  }

  function finalizeStarts(starts, mode) {
    if (!starts.length) return { headers: [], mode: 'none', page1Inferred: false };
    const gaps = starts.slice(1).map((v, i) => v - starts[i]);
    const medGap = median(gaps);
    if (starts[0] <= 5) {
      return { headers: starts, mode, page1Inferred: false };
    }
    // Page 1 often omits the running header (e.g. IEEE/Elsevier/Springer title page).
    if (starts[0] <= Math.max(medGap * 2.2, 15)) {
      return { headers: [0, ...starts], mode, page1Inferred: true };
    }
    return { headers: [], mode: 'none', page1Inferred: false };
  }

  function detectPages(blocks) {
    const groups = new Map();
    (blocks || []).forEach((s, i) => {
      const key = headerKey(s);
      if (!key) return;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(i);
    });

    const strong = [...groups.values()].filter(g => isValidGroup(g, 3));
    if (strong.length === 1) {
      return finalizeStarts(strong[0], 'repeated-header');
    }
    if (strong.length === 2) {
      const alt = checkAlternating(strong);
      if (alt) return finalizeStarts(alt, 'alternating-headers');
      return { headers: [], mode: 'none', page1Inferred: false };
    }
    if (strong.length === 0) {
      // Check for shorter papers with alternating odd/even headers (2+ each = 4+ pages).
      const pairs = [...groups.values()].filter(g => isValidGroup(g, 2));
      if (pairs.length === 2) {
        const alt = checkAlternating(pairs);
        if (alt) return finalizeStarts(alt, 'alternating-headers');
      }
    }
    return { headers: [], mode: 'none', page1Inferred: false };
  }

  function boundaries(blocks) {
    return detectPages(blocks).headers;
  }

  function findPassage(blocks, quote) {
    const docs = (blocks || []).map(clean);
    const q = clean(stripEllipsis(quote));
    if (q.length < 12) {
      return { hits: [], index: -1, endIndex: -1, matchMode: 'none' };
    }

    // Pass 1: single-block exact normalized match.
    const hits = [];
    docs.forEach((s, i) => { if (s.includes(q)) hits.push(i); });
    if (hits.length === 1) {
      return { hits, index: hits[0], endIndex: hits[0], matchMode: 'single-block' };
    }
    if (hits.length > 1) {
      return { hits, index: -1, endIndex: -1, matchMode: 'ambiguous' };
    }

    // Pass 2: cross-paragraph match (citations spanning 2+ .paragraph blocks).
    const offsets = [];
    let cursor = 0;
    for (let i = 0; i < docs.length; i++) {
      const start = cursor;
      cursor += docs[i].length;
      offsets.push([start, cursor]);
    }
    const joined = docs.join('');
    const spans = [];
    let pos = joined.indexOf(q);
    while (pos !== -1) {
      const endPos = pos + q.length;
      let startIdx = -1, endIdx = -1;
      for (let i = 0; i < offsets.length; i++) {
        if (startIdx === -1 && offsets[i][1] > pos) startIdx = i;
        if (offsets[i][0] < endPos) endIdx = i;
        if (offsets[i][0] >= endPos) break;
      }
      if (startIdx !== -1 && endIdx !== -1) spans.push([startIdx, endIdx]);
      pos = joined.indexOf(q, pos + 1);
    }

    if (spans.length === 1) {
      return {
        hits: [spans[0][0]],
        index: spans[0][0],
        endIndex: spans[0][1],
        matchMode: 'multi-block'
      };
    }
    if (spans.length > 1) {
      return {
        hits: spans.map(s => s[0]),
        index: -1,
        endIndex: -1,
        matchMode: 'ambiguous'
      };
    }
    return { hits: [], index: -1, endIndex: -1, matchMode: 'none' };
  }

  function compareNumbers(claimText, sourceText, citationNumber) {
    // Compare numbers/metrics in the AI sentence against the cited passage.
    const claim = String(claimText || '');
    const sourceNorm = String(sourceText || '').replace(/(\d),(\d{3})\b/g, '$1$2');
    const regex = /(?<![a-zA-Z0-9_])(\d+(?:,\d{3})*(?:\.\d+)?)\s*(%|ms|s|gbps|mbps|kbps|mb\/s|kb\/s|gb|mb|tb|ghz|mhz|khz|hz)?(?![a-zA-Z0-9_])/gi;
    const seen = new Set();
    const matched = [];
    const unmatched = [];
    const citeStr = String(citationNumber || '').trim();

    for (const m of claim.matchAll(regex)) {
      const rawNum = m[1];
      const unit = m[2] || '';
      const num = rawNum.replace(/,/g, '');
      const hasDetail = Boolean(unit) || num.includes('.');
      // Skip bare single-digit integers (often list/citation markers like "1 2") and the citation number itself.
      if (!hasDetail && (num === citeStr || Number(num) < 10)) continue;
      const label = unit ? (unit === '%' ? rawNum + '%' : rawNum + ' ' + unit) : rawNum;
      const key = num + '|' + unit.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      const escaped = num.replace('.', '\\.');
      const found = new RegExp(`(?<!\\d)${escaped}(?!\\d)`).test(sourceNorm);
      (found ? matched : unmatched).push(label);
      if (matched.length + unmatched.length >= 8) break;
    }
    return { matched, unmatched };
  }

  function formatBibtex(meta) {
    if (!meta || !meta.title) return '';
    const entryType = meta.type === 'proceedings-article' ? 'inproceedings'
      : meta.type === 'journal-article' ? 'article' : 'misc';
    const firstLast = (meta.authors?.[0]?.family || 'paper').toLowerCase().replace(/[^a-z0-9]/g, '') || 'paper';
    const year = meta.year ? String(meta.year) : '';
    const titleWord = (meta.title.toLowerCase().match(/\b(?!a\b|an\b|the\b|of\b|in\b|on\b|for\b|with\b)[a-z]{3,}\b/) || ['work'])[0];
    const citeKey = `${firstLast}${year}${titleWord}`;

    const authorStr = (meta.authors || [])
      .map(a => [a.family, a.given].filter(Boolean).join(', '))
      .filter(Boolean)
      .join(' and ');

    const lines = [`@${entryType}{${citeKey},`];
    const addField = (k, v) => { if (v) lines.push(`  ${k} = {${v}},`); };
    addField('author', authorStr);
    addField('title', `{${meta.title}}`);
    addField(entryType === 'inproceedings' ? 'booktitle' : 'journal', meta.venue);
    addField('year', year);
    addField('volume', meta.volume);
    addField('number', meta.issue);
    addField('pages', meta.pages);
    addField('doi', meta.doi);
    if (!meta.doi && meta.url) addField('url', meta.url);
    lines[lines.length - 1] = lines[lines.length - 1].replace(/,$/, '');
    lines.push('}');
    return lines.join('\n');
  }

  function analyze(blocks, quote, sourceName) {
    const pages = detectPages(blocks);
    const match = findPassage(blocks, quote);
    const identifiers = extractIdentifiers(blocks, sourceName);
    const page = match.index < 0 ? 0 : pages.headers.filter(x => x <= match.index).length;
    const endPage = match.endIndex < 0 ? 0 : pages.headers.filter(x => x <= match.endIndex).length;
    return {
      headers: pages.headers,
      headerMode: pages.mode,
      page1Inferred: pages.page1Inferred,
      hits: match.hits,
      index: match.index,
      endIndex: match.endIndex,
      matchMode: match.matchMode,
      page: page || null,
      endPage: endPage || null,
      dois: identifiers.dois,
      identifiers
    };
  }

  return {
    analyze,
    clean,
    boundaries,
    detectPages,
    findPassage,
    doiCandidates,
    extractIdentifiers,
    compareNumbers,
    formatBibtex
  };
})();
if (typeof module !== 'undefined') module.exports = PageLens;
