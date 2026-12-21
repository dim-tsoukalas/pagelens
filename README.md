# PageLens Lab • developer starter

## First run, no setup

Extract the ZIP into its own directory. Double-click demo.html. Click 1 and expect Estimated page 2. Press Escape, click 2 and expect an ambiguous passage with no page number. Click 3 and expect no match. The synthetic study has three simulated pages. The separate two-page PDF in research tests a different experiment.

## Install on desktop Chrome

Disable earlier PageLens versions. Open chrome://extensions, turn on Developer mode, click Load unpacked and select the extracted directory that directly contains manifest.json. Refresh the notebook. The toolbar button opens the offline demo.

Hover over a numbered citation until the passage appears, then click it. The extension adds a floating preview and lets the site's normal source action run. It creates no sidebar. If the site doesn't expose the excerpt, select a sentence in the displayed source and press Alt + Shift + L (Option + Shift + L on Mac). The extension reads rendered text on the two notebook hosts, stores nothing and makes no network requests. There is no upload or local folder permission.

## Code map

- E1 • content.js contains the experimental site selectors, citation event handling, displayed source extraction and popup. Start here for live debugging. Check that the selected passage belongs to the displayed source. Multiple visible previews, delayed rendering or a stale viewer can produce a mismatch.
- E4 • engine.js contains normalization, DOI candidate extraction, repeated-header detection and passage lookup. It accepts a single matching paragraph and at least three consistent header prefixes. It assumes the first header is page 1. A page may be missing, a heading may repeat or only part of the source may have loaded. Treat every estimate as unverified. It cannot reproduce PDF layout.
- demo.html and demo.js are an offline fixture for the same scripts. Edit the blocks and test more layouts. Reload the extension and notebook after changing the scripts.
- E2, E3 and E5 • research/probe.py contains optional command-line experiments, deliberately separate from Chrome. No server, npm install or build step is needed.

## Run tests from the extracted directory

Use Node 20+ and Python 3.11 or 3.12. On Windows use py instead of python3 if necessary.

```sh
node test.cjs
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r research/requirements.txt
python research/test_probe.py
python research/probe.py match research/sample.pdf "The median delay fell"
```

On Windows PowerShell use .venv\\Scripts\\Activate.ps1 for activation. The match command prints PDF page positions and rectangles. It reads a local test fixture and never uploads anything. PDF extraction needs PyMuPDF. Check its licensing before shipping a commercial product.

## Optional network experiments

These are separate development commands. Use public identifiers only. No document text is sent. The DOI command sends the given DOI to Crossref and OpenAlex. It returns candidate links and versions, never downloads a paper, and does not establish that pagination matches. Set OPENALEX_API_KEY in your environment if required. Test with this public DOI.

```sh
python3 research/probe.py doi 10.1038/nature14539
```

Google's preview API requires a supported account and an OAuth access token with the notebook.readonly scope. Follow https://developers.google.com/notebook/docs/authentication and set NOTEBOOK_TOKEN privately in your shell. Never put secrets in source code or a chat. These commands read the first results page only. Replace NOTEBOOK_ID with the identifier after notebooks/ in the resource name. Output may contain private metadata.

```sh
python3 research/probe.py notebooks
python3 research/probe.py sources NOTEBOOK_ID
```

References: https://developers.google.com/notebook/docs/sources and https://help.openalex.org/data/locations/

## First measurement

Pick ten citations in a single existing notebook. Record the visible source name, passage found, estimated page, independently checked PDF page and reason for each failure. Count unknowns separately from incorrect estimates. Test with additional journals before tuning the header rule.

Verified on synthetic data only. Browser tests covered the standalone demo. Network calls were mocked. The Google API does not provide a general original upload download method in the documented source interface. The Chrome prototype does not automatically retrieve a PDF or send metadata to the Python script.
