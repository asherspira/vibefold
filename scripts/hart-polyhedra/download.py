#!/usr/bin/env python3
"""Download every .wrl linked from the crawled index (see crawl.json) into ../raw/.
Cached: existing non-empty files are never re-fetched. Sequential, ~1 s delay."""
import os, json, time, urllib.request, urllib.parse
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "raw")
BASE = "https://www.georgehart.com/virtual-polyhedra/"
UA = "VibeFold-polyhedra-converter/1.0 (non-commercial art/learning project; polite sequential fetch)"

def main():
    models = json.load(open(os.path.join(ROOT, "crawl.json")))["models"]
    log = {}; last = 0.0
    for m in models:
        rel = m["path"]
        dest = os.path.join(RAW, rel[:-4] + ".vrml")
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        if os.path.exists(dest) and os.path.getsize(dest) > 0:
            log[rel] = "cached"; continue
        wait = 1.0 - (time.time() - last)
        if wait > 0: time.sleep(wait)
        url = BASE + urllib.parse.quote(rel[:-4] + ".vrml", safe="/()'_-.,")  # site serves the .wrl links as .vrml
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                data = r.read(); ct = r.headers.get("Content-Type")
            if not data.lstrip().startswith(b"#VRML"):
                log[rel] = "not-vrml:" + str(ct)
            else:
                with open(dest, "wb") as f: f.write(data)
                log[rel] = "ok"
        except Exception as e:
            log[rel] = "error:" + str(e)
        last = time.time()
    json.dump(log, open(os.path.join(ROOT, "download_log.json"), "w"), indent=1)
    import collections
    print(collections.Counter(v.split(":")[0] for v in log.values()))

if __name__ == "__main__":
    main()
