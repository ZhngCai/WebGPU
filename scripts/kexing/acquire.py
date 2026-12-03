"""Produce a search plan or acquire a single explicitly reviewed public model."""

import argparse
import json
import os
import sys
import tempfile
import time
from datetime import datetime, timezone
from http.client import IncompleteRead
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

from source_review import ROOT, assert_private, inspect, public_url, read_review

QUERIES = (
    '"科兴科学园" 南山 (BIM OR Revit OR IFC OR RVT OR 建筑模型 OR 三维模型)',
    '"科兴科学园" 南山 (建筑 CAD 图纸 OR 施工图 OR 建筑立面图 OR 竣工图)',
    '"科兴科学园" 南山 (建筑平面图 OR 室内平面图 OR 楼层平面图)',
    '"科兴科学园" 南山 (激光扫描 OR 点云 OR 测绘 OR 实景三维 OR 3D Tiles)',
    '"Kexing Science Park" Shenzhen (BIM OR 3D Model OR Revit OR IFC OR Architectural Model)',
    '"Kexing Science Park" Nanshan (Floor Plan OR Building CAD OR Interior Model OR LiDAR OR Point Cloud)',
    '"Kexing Science Park" Shenzhen (site:sketchfab.com OR site:bimobject.com OR site:autodesk.com OR site:grabcad.com)',
    '"科兴科学园" (site:sketchupbar.com OR site:sz.gov.cn OR site:buildingsmart.org OR site:github.com)',
)


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError("Redirect stopped. Have a reviewer verify the final source/access; no redirect was followed.")


def request(url, headers=None):
    return build_opener(NoRedirects()).open(Request(url, headers=headers or {}), timeout=30)


def discover(live):
    audit = json.loads((ROOT / "src/experiments/kexing/evidence.json").read_text(encoding="utf-8"))
    audit["queries"] = list(QUERIES)
    if live:
        key = os.environ.get("BRAVE_SEARCH_API_KEY")
        if not key:
            raise ValueError("Live search needs an authorized Brave Search API key; use the offline search plan otherwise.")
        audit["searchedAt"] = datetime.now(timezone.utc).isoformat()
        audit["unreviewedHits"] = []
        seen = set()
        for index, query in enumerate(QUERIES, 1):
            print(f"Search {index}/{len(QUERIES)}", file=sys.stderr)
            url = "https://api.search.brave.com/res/v1/web/search?" + urlencode({"q": query, "count": 5})
            if index > 1:
                time.sleep(1.1)
            with request(url, {"X-Subscription-Token": key, "Accept": "application/json"}) as response:
                data = json.load(response)
            for hit in data.get("web", {}).get("results", []):
                if hit["url"] not in seen:
                    seen.add(hit["url"])
                    audit["unreviewedHits"].append({"url": hit["url"], "title": hit["title"], "state": "unreviewed"})
    return audit


def download(review, storage, scan):
    if review["access"] != "open" or review.get("allowDownload") is not True:
        raise ValueError("Download paused: user authorization or manual review is required.")
    url = review.get("downloadUrl")
    parsed = public_url(url)
    if parsed.query or parsed.fragment or Path(parsed.path).suffix.lower() != f'.{review["format"]}':
        raise ValueError("Review must record the public direct file URL, not a landing page or signed link.")
    target = storage / review["buildingId"].split("/")[1] / review["version"] / f'source.{review["format"]}'
    assert_private(target)
    if target.exists() or target.with_name("receipt.json").exists():
        raise ValueError("This download version already exists; it will not be overwritten.")
    target.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(1, 4):
        try:
            with request(url) as response, tempfile.NamedTemporaryFile(dir=target.parent) as temp:
                if response.status != 200 or response.headers.get_content_type() in {"text/html", "application/xhtml+xml"}:
                    raise ValueError("Expected a complete direct model file; review the landing page/access manually.")
                if (size := response.headers.get("Content-Length")) is not None and int(size) != review["bytes"]:
                    raise ValueError("Server size does not match the reviewed file.")
                received = 0
                blocks = 0
                for chunk in iter(lambda: response.read(1024**2), b""):
                    received += len(chunk)
                    if received > review["bytes"]:
                        raise ValueError("Download exceeds the reviewed size.")
                    temp.write(chunk)
                    blocks += 1
                    if blocks == 1 or blocks % 16 == 0 or received == review["bytes"]:
                        print(f"Download {received}/{review['bytes']} bytes", file=sys.stderr)
                temp.flush()
                if received < review["bytes"]:
                    raise ConnectionError("Interrupted download.")
                integrity, _ = inspect(Path(temp.name), review, scan)
                receipt = {
                    **integrity, "state": "private-quarantine", "url": url, "source": review["url"],
                    "license": review["license"], "licenseUrl": review["licenseUrl"], "site": review["site"],
                    "buildingId": review["buildingId"], "version": review["version"], "format": review["format"],
                    "downloadedAt": datetime.now(timezone.utc).isoformat(), "file": str(target),
                }
                os.link(temp.name, target)
                with target.with_name("receipt.json").open("x", encoding="utf-8") as record:
                    json.dump(receipt, record, indent=2)
                return receipt
        except HTTPError as error:
            if error.code in {401, 402, 403, 407, 451}:
                raise ValueError(f"Download paused (HTTP {error.code}); user authorization is required.") from error
            if error.code not in {408, 429, 500, 502, 503, 504}:
                raise
            print(f"Attempt {attempt}: HTTP {error.code}", file=sys.stderr)
        except (URLError, TimeoutError, ConnectionError, IncompleteRead) as error:
            print(f"Attempt {attempt}: {error}", file=sys.stderr)
        if attempt < 3:
            time.sleep(attempt * 2)
    raise ValueError("Download failed after three attempts; no unverified file was saved.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    search = commands.add_parser("discover", help="Output the search plan and reviewed inventory as JSON")
    search.add_argument("--live", action="store_true", help="Opt in to the official Brave Search API")
    fetch = commands.add_parser("download", help="Quarantine a reviewed, direct public file")
    fetch.add_argument("--review", type=Path, required=True)
    fetch.add_argument("--storage", type=Path, required=True)
    fetch.add_argument("--scan", action="store_true", help="Require a successful ClamAV scan")
    args = parser.parse_args()
    try:
        result = discover(args.live) if args.command == "discover" else download(read_review(args.review), args.storage, args.scan)
        print(json.dumps(result, ensure_ascii=False, indent=2))
    except HTTPError as error:
        parser.exit(1, f"HTTP {error.code}: stopped; check access, API entitlement or service status.\n")
    except (ValueError, OSError, KeyError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
