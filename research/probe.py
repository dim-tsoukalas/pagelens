"""Read-only experiments. Network access only for explicit notebooks, sources and doi commands."""
import argparse
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from urllib.error import HTTPError, URLError


def get(url, headers=None):
    req = urllib.request.Request(url, headers=headers or {})
    with urllib.request.urlopen(req, timeout=20) as response:
        return json.load(response)


def google(resource):
    token = os.environ.get("NOTEBOOK_TOKEN")
    if not token:
        raise ValueError("Set NOTEBOOK_TOKEN to a temporary read-only Google OAuth access token.")
    url = "https://notebook.googleapis.com/v1/notebooks"
    if resource:
        url += "/" + urllib.parse.quote(resource, safe="") + "/sources"
    return get(url, {"Authorization": "Bearer " + token})


def candidates(work):
    return [{"url": loc["pdf_url"], "version": loc.get("version")}
            for loc in work.get("locations", [])
            if loc.get("is_oa") and (loc.get("pdf_url") or "").startswith("https://")]


def discover(doi):
    if not re.fullmatch(r"10\.\d{4,9}/\S+", doi):
        raise ValueError("Provide a DOI beginning with 10., without a URL prefix.")
    path = urllib.parse.quote(doi, safe="/")
    meta = get("https://api.crossref.org/works/" + path)["message"]
    output = {"doi": doi, "title": meta.get("title"), "year": meta.get("published")}
    args = {"select": "title,doi,locations"}
    if os.getenv("OPENALEX_API_KEY"):
        args["api_key"] = os.environ["OPENALEX_API_KEY"]
    try:
        work = get("https://api.openalex.org/works/https://doi.org/" + path
                   + "?" + urllib.parse.urlencode(args))
        output["open_access_candidates"] = candidates(work)
    except HTTPError as exc:
        output["openalex_status"] = exc.code
    return output


def match(path, phrase):
    import fitz
    if len(phrase.strip()) < 8:
        raise ValueError("Use a longer phrase.")
    with fitz.open(path) as doc:
        pages = []
        for page in doc:
            boxes = page.search_for(phrase)
            if boxes:
                pages.append({"pdf_page": page.number + 1, "label": page.get_label() or None,
                              "rectangles": [list(r) for r in boxes]})
        return {"matching_pages": pages, "unique_page": len(pages) == 1}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="cmd", required=True)
    commands.add_parser("notebooks")
    commands.add_parser("sources").add_argument("notebook_id")
    commands.add_parser("doi").add_argument("identifier")
    pdf = commands.add_parser("match")
    pdf.add_argument("path")
    pdf.add_argument("phrase")
    args = parser.parse_args()
    if args.cmd == "doi":
        result = discover(args.identifier)
    elif args.cmd == "match":
        result = match(args.path, args.phrase)
    else:
        result = google(getattr(args, "notebook_id", None))
    print(json.dumps(result, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except HTTPError as exc:
        sys.exit(f"HTTP {exc.code}. Check permissions, identifier and service limits.")
    except URLError:
        sys.exit("Network request failed. Check connectivity.")
    except (ValueError, FileNotFoundError) as exc:
        sys.exit(str(exc))
