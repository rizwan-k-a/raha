"""Step 1: download every open dataset into data/raw/<source_id>/ and record SHA-256 hashes.

Files already present are kept (delete them to force a fresh download).
Usage: python database/etl/download.py
"""
import json
import sys
import urllib.request

from common import RAW, SOURCES, sha256_file


def fetch(urls, dest):
    for url in urls:
        try:
            print(f"  downloading {url}")
            req = urllib.request.Request(url, headers={"User-Agent": "raha-research-build/1.0"})
            with urllib.request.urlopen(req, timeout=120) as r, open(dest, "wb") as f:
                while chunk := r.read(1 << 20):
                    f.write(chunk)
            return url
        except Exception as e:  # try the next mirror
            print(f"    failed: {e}")
    return None


def main():
    manifest = {}
    missing = []
    for sid, src in SOURCES.items():
        folder = RAW / sid
        folder.mkdir(parents=True, exist_ok=True)
        for name, urls in src["files"].items():
            dest = folder / name
            used = "already present"
            if not dest.exists() or dest.stat().st_size == 0:
                used = fetch(urls, dest)
                if used is None:
                    missing.append(f"{sid}/{name}")
                    dest.unlink(missing_ok=True)
                    continue
            manifest[f"{sid}/{name}"] = {"sha256": sha256_file(dest), "bytes": dest.stat().st_size, "from": used}
            print(f"  ok {sid}/{name}  {manifest[f'{sid}/{name}']['bytes']:,} bytes")
    (RAW / "MANIFEST.json").write_text(json.dumps(manifest, indent=2))
    if missing:
        print("\nCould not download:", ", ".join(missing))
        print("Download them in a browser from the URLs in database/etl/common.py and place them in data/raw/<source>/.")
        sys.exit(1)


if __name__ == "__main__":
    main()
