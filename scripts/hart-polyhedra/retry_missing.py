#!/usr/bin/env python3
"""Retry crawl entries whose download failed, trying case variants of the path
(lowercase directory, case-swapped filename). Same polite ~1 s rate as download.py.
Also records responses that were HTTP 200 but empty."""
import os, json, time, urllib.request, urllib.parse
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "raw")
BASE = "https://www.georgehart.com/virtual-polyhedra/"
UA = "VibeFold-polyhedra-converter/1.0 (non-commercial art/learning project; polite sequential fetch)"

def variants(rel):
    stem = rel[:-4]
    d, f = os.path.split(stem)
    out = []
    for dd in dict.fromkeys([d, d.lower(), 'vrml']):
        for ff in dict.fromkeys([f, f.lower(), f[:1].lower() + f[1:], f[:1].upper() + f[1:]]):
            out.append((dd + '/' + ff if dd else ff) + '.vrml')
    return out

def get(path):
    url = BASE + urllib.parse.quote(path, safe="/()'_-.,")
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, b''
    except Exception as e:
        return str(e), b''

def main():
    log = json.load(open(os.path.join(ROOT, "download_log.json")))
    res = {}
    last = 0
    for rel, st in log.items():
        dest = os.path.join(RAW, rel[:-4] + ".vrml")
        if os.path.exists(dest) and os.path.getsize(dest) > 0:
            continue
        attempts = []
        for v in variants(rel):
            wait = 1.0 - (time.time() - last)
            if wait > 0: time.sleep(wait)
            code, data = get(v); last = time.time()
            attempts.append([v, code, len(data)])
            if code == 200 and data.lstrip().startswith(b'#VRML'):
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                open(dest, 'wb').write(data)
                break
            if code == 200 and len(data) == 0:
                break  # file exists on server but is empty; variants won't help
        res[rel] = {"original": st, "attempts": attempts,
                    "recovered_from": attempts[-1][0] if os.path.exists(dest) and os.path.getsize(dest) > 0 else None}
        print(rel, res[rel]["recovered_from"], attempts, flush=True)
    json.dump(res, open(os.path.join(ROOT, "download_retry_log.json"), "w"), indent=1)

if __name__ == "__main__":
    main()
