const assert = require('node:assert/strict');
const { analyze, doiCandidates, extractIdentifiers, compareNumbers, formatBibtex } = require('./engine.js');

// 1. Original 6 baseline checks
const h = 'Computer Networks 219 (2022) 109457';
const repeat = 'Repeated passage in methods and results';
const phrase = 'Latency fell from 42 to 31 milliseconds.';
const rows = [h, repeat, 'Other', h + ' Authors', phrase, repeat, h + ' Authors', 'Conclusion'];
assert.equal(analyze(rows, phrase.toUpperCase()).page, 2);
assert.equal(analyze(rows, repeat).page, null);
assert.equal(analyze(rows, 'Something never mentioned').page, null);
assert.equal(analyze([phrase], phrase).page, null);
assert.equal(analyze(rows, phrase.replace('31', '32')).index, -1);
assert.deepEqual(doiCandidates(['doi:10.1234/EXAMPLE.', 'References', '10.1234/another']), ['10.1234/example']);

// 2. Cross-paragraph (multi-block) citation matching + ellipsis stripping
const crossQuote = '...2. Results ' + phrase + ' ' + repeat + '...';
const crossRows = [h, repeat, 'Other', h + ' Authors', '2. Results', phrase, repeat, h + ' Authors', 'Conclusion'];
const crossRes = analyze(crossRows, crossQuote);
assert.equal(crossRes.matchMode, 'multi-block');
assert.equal(crossRes.index, 4);
assert.equal(crossRes.endIndex, 6);
assert.equal(crossRes.page, 2);

// 3. Missing page-1 header (e.g. IEEE/Elsevier title page has no running header)
const noP1 = [
  'Title of Paper', 'Abstract text here.', 'Introduction paragraph one.', 'Introduction paragraph two.',
  'Related work paragraph.', 'Setup paragraph.',
  'IEEE Transactions on Networking 2025', 'Page two intro.', 'The throughput reached 9.4 Gbps under load.', 'More page two.',
  'IEEE Transactions on Networking 2025', 'Page three intro.', 'Packet loss remained below 0.1 percent.', 'More page three.',
  'IEEE Transactions on Networking 2025', 'Page four conclusion.', 'Final remarks on deployment.'
];
const p1Res = analyze(noP1, 'Introduction paragraph two.');
assert.equal(p1Res.page1Inferred, true);
assert.equal(p1Res.page, 1);
assert.equal(analyze(noP1, 'The throughput reached 9.4 Gbps under load.').page, 2);
assert.equal(analyze(noP1, 'Packet loss remained below 0.1 percent.').page, 3);

// 4. Alternating odd/even running headers (missing page-1 header)
const alternating = [
  'Conflict Detection in Networks', 'Abstract of the study.', 'Intro paragraph one.', 'Intro paragraph two.',
  'Intro paragraph three.', 'Intro paragraph four.',
  '2  J. Smith et al.', 'System model paragraph.', 'Intent intersection checks time intervals.', 'Model details.',
  'Conflict Detection  3', 'Evaluation setup paragraph.', 'We tested 120 network topologies.', 'Topology details.',
  '4  J. Smith et al.', 'Discussion paragraph.', 'Overhead stays under 4 milliseconds.', 'Discussion details.',
  'Conflict Detection  5', 'Conclusion paragraph.', 'Future work includes multi-domain routing.'
];
const altP1 = analyze(alternating, 'Intro paragraph three.');
assert.equal(altP1.headerMode, 'alternating-headers');
assert.equal(altP1.page1Inferred, true);
assert.equal(altP1.page, 1);
assert.equal(analyze(alternating, 'Intent intersection checks time intervals.').page, 2);
assert.equal(analyze(alternating, 'We tested 120 network topologies.').page, 3);
assert.equal(analyze(alternating, 'Overhead stays under 4 milliseconds.').page, 4);
assert.equal(analyze(alternating, 'Future work includes multi-domain routing.').page, 5);

// 5. Identifier extraction (DOI + arXiv + Elsevier PII from filename)
const ids = extractIdentifiers(
  ['arXiv:2401.12345v2 [cs.NI]', 'doi: 10.1016/j.comnet.2022.109457.', 'References', '10.9999/ignored'],
  '1-s2.0-S1389128622004911-main.pdf'
);
assert.deepEqual(ids.dois, ['10.1016/j.comnet.2022.109457']);
assert.deepEqual(ids.arxivIds, ['2401.12345v2']);
assert.deepEqual(ids.piis, ['S1389128622004911']);

// 6. Number comparison (AI claim vs. cited source)
const numCheck = compareNumbers(
  'In 5G slices, throughput hit 15.8 MB/s with 8 ms jitter and 92.7% accuracy 2.',
  'Slice 1 reached a maximum of 15.8MB/s and 8ms jitter delay with 92.1% accuracy.',
  '2'
);
assert.deepEqual(numCheck.matched, ['15.8 MB/s', '8 ms']);
assert.deepEqual(numCheck.unmatched, ['92.7%']);

// 7. BibTeX generation
const bib = formatBibtex({
  type: 'journal-article',
  title: 'IBN-ZTSA: AI-IBN for Zero Touch Service Automation',
  authors: [{ given: 'Khizar', family: 'Abbas' }, { given: 'Yeongpil', family: 'Cho' }],
  venue: 'IEEE Communications Standards Magazine',
  year: 2025,
  volume: '9',
  issue: '2',
  pages: '15-22',
  doi: '10.1109/mcomstd.2025.3568906'
});
assert.ok(bib.startsWith('@article{abbas2025ibn,'));
assert.ok(bib.includes('author = {Abbas, Khizar and Cho, Yeongpil}'));
assert.ok(bib.includes('pages = {15-22}'));

console.log('23 engine checks passed');
