importScripts('engine.js');

chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL('demo.html') });
});

// In-memory cache so repeated citation clicks in the same paper make only 1 API call.
const lookupCache = new Map();

async function fetchJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function summarizeAuthors(authors) {
  if (!authors?.length) return '';
  const first = [authors[0].given, authors[0].family].filter(Boolean).join(' ');
  if (authors.length === 1) return first;
  if (authors.length === 2) {
    const second = [authors[1].given, authors[1].family].filter(Boolean).join(' ');
    return `${first} & ${second}`;
  }
  return `${first} et al.`;
}

function parseCrossref(item) {
  const authors = (item.author || []).map(a => ({ given: a.given || '', family: a.family || '' }));
  const year = item.published?.['date-parts']?.[0]?.[0]
    || item.issued?.['date-parts']?.[0]?.[0]
    || null;
  const doi = item.DOI || '';
  const meta = {
    doi,
    type: item.type || 'journal-article',
    title: (item.title?.[0] || '').trim(),
    authors,
    authorsShort: summarizeAuthors(authors),
    venue: (item['container-title']?.[0] || '').trim(),
    year,
    volume: item.volume || '',
    issue: item.issue || '',
    pages: item.page || item['article-number'] || '',
    doiUrl: doi ? `https://doi.org/${doi}` : (item.URL || ''),
    oaPdfUrl: null,
    oaVersion: null
  };
  meta.bibtex = PageLens.formatBibtex(meta);
  return meta;
}

function pickBestOaPdf(work) {
  const rank = { publishedVersion: 3, acceptedVersion: 2, submittedVersion: 1 };
  const locs = (work?.locations || [])
    .filter(l => l.is_oa && typeof l.pdf_url === 'string' && l.pdf_url.startsWith('https://'))
    .sort((a, b) => (rank[b.version] || 0) - (rank[a.version] || 0));
  return locs[0] ? { url: locs[0].pdf_url, version: locs[0].version || null } : null;
}

async function lookupOpenAlexOa(doi) {
  try {
    const work = await fetchJson(
      `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doi)}?select=locations`
    );
    return pickBestOaPdf(work);
  } catch (_) {
    return null;
  }
}

async function lookupArxiv(arxivId) {
  const cleanId = arxivId.replace(/^arxiv:/i, '');
  const res = await fetch(`https://export.arxiv.org/api/query?id_list=${encodeURIComponent(cleanId)}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = await res.text();
  const entry = xml.match(/<entry>([\s\S]*?)<\/entry>/)?.[1];
  if (!entry) return null;

  const title = (entry.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '').replace(/\s+/g, ' ').trim();
  const year = Number((entry.match(/<published>(\d{4})/) || [])[1]) || null;
  const authorNames = [...entry.matchAll(/<name>([\s\S]*?)<\/name>/g)].map(m => m[1].trim());
  const authors = authorNames.map(full => {
    const parts = full.split(/\s+/);
    const family = parts.pop() || '';
    return { given: parts.join(' '), family };
  });

  const meta = {
    doi: '',
    type: 'misc',
    title,
    authors,
    authorsShort: summarizeAuthors(authors),
    venue: `arXiv:${cleanId}`,
    year,
    volume: '',
    issue: '',
    pages: '',
    url: `https://arxiv.org/abs/${cleanId}`,
    doiUrl: `https://arxiv.org/abs/${cleanId}`,
    oaPdfUrl: `https://arxiv.org/pdf/${cleanId}.pdf`,
    oaVersion: 'submittedVersion'
  };
  meta.bibtex = PageLens.formatBibtex(meta);
  return meta;
}

async function lookupPaper(identifiers) {
  const doi = identifiers?.dois?.[0] || '';
  const pii = identifiers?.piis?.[0] || '';
  const arxivId = identifiers?.arxivIds?.[0] || '';
  const cacheKey = doi ? `doi:${doi}` : pii ? `pii:${pii}` : arxivId ? `arxiv:${arxivId}` : '';
  if (!cacheKey) return null;
  if (lookupCache.has(cacheKey)) return lookupCache.get(cacheKey);

  let paper = null;
  if (doi) {
    const [cr, oa] = await Promise.allSettled([
      fetchJson(`https://api.crossref.org/works/${encodeURIComponent(doi)}`),
      lookupOpenAlexOa(doi)
    ]);
    if (cr.status === 'fulfilled' && cr.value?.message) {
      paper = parseCrossref(cr.value.message);
      if (oa.status === 'fulfilled' && oa.value) {
        paper.oaPdfUrl = oa.value.url;
        paper.oaVersion = oa.value.version;
      }
    }
  } else if (pii) {
    const cr = await fetchJson(
      `https://api.crossref.org/works?filter=alternative-id:${encodeURIComponent(pii)}&rows=1`
    );
    const item = cr?.message?.items?.[0];
    if (item) {
      paper = parseCrossref(item);
      if (paper.doi) {
        const oa = await lookupOpenAlexOa(paper.doi);
        if (oa) {
          paper.oaPdfUrl = oa.url;
          paper.oaVersion = oa.version;
        }
      }
    }
  } else if (arxivId) {
    paper = await lookupArxiv(arxivId);
  }

  if (paper) lookupCache.set(cacheKey, paper);
  return paper;
}

async function fetchPdfBase64(url) {
  if (typeof url !== 'string' || !url.startsWith('https://')) {
    throw new Error('Invalid PDF URL');
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const ct = res.headers.get('content-type') || '';
  if (ct && !ct.includes('pdf') && !ct.includes('octet-stream')) {
    throw new Error(`Unexpected content-type: ${ct}`);
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength > 25 * 1024 * 1024) throw new Error('PDF exceeds 25 MB limit');
  return bytesToBase64(new Uint8Array(buf));
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'lookup-paper') {
    lookupPaper(msg.identifiers)
      .then(paper => sendResponse({ ok: true, paper }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }
  if (msg?.type === 'fetch-pdf') {
    fetchPdfBase64(msg.url)
      .then(base64 => sendResponse({ ok: true, base64 }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
    return true;
  }
});
