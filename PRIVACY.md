# PageLens Privacy Policy

*Last updated: December 21, 2026*

PageLens is designed to respect academic privacy and runs locally in your browser without any backend server or user accounts.

## Data We Do NOT Collect

- PageLens does **not** collect, store on external servers, sell, or share personal information, browsing history, NotebookLM prompts, or document text.
- PageLens does **not** upload local PDF files. If you choose to use the optional **Link PDF Folder** feature, Chrome reads matching PDF files strictly inside your browser using the File System Access API and stores only the local folder handle in your browser's `IndexedDB`.

## External Network Requests

When a citation's source document contains a public scholarly identifier (a **DOI**, **Elsevier PII**, or **arXiv ID**), PageLens sends **only that public identifier** to public academic metadata APIs to retrieve bibliographic details (title, authors, venue, BibTeX) and check open-access PDF availability:

- **Crossref API** (`https://api.crossref.org`)
- **OpenAlex API** (`https://api.openalex.org`)
- **arXiv API & PDFs** (`https://export.arxiv.org`, `https://arxiv.org`)

No document paragraphs, AI chat messages, filenames, or personal identifiers are ever transmitted to these services. If a document has no public DOI, PII, or arXiv ID (such as unpublished drafts or private notes), PageLens makes zero external network requests.

## Permissions Used

- **Content scripts on `notebooklm.google.com` and `notebook.google.com`:** Needed solely to detect citation clicks and display the floating evidence viewer.
- **Host permissions for Crossref, OpenAlex, and arXiv:** Needed to fetch public paper metadata and open-access arXiv PDFs from the extension's background service worker.

## Contact

For questions or privacy inquiries, please open an issue on the project's GitHub repository.
