#!/usr/bin/env python3
"""Crawl Hart's Virtual Polyhedra index pages (HTML only) and collect .wrl links.
Caches every fetched HTML page under ../pages/. Sequential, ~1 s delay."""
import os, re, time, json, urllib.request, urllib.parse
from html.parser import HTMLParser

BASE = "https://www.georgehart.com/virtual-polyhedra/"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGES = os.path.join(ROOT, "pages")
UA = "VibeFold-polyhedra-converter/1.0 (non-commercial art/learning project; polite sequential fetch)"
last = [0.0]

def fetch(url, dest):
    if os.path.exists(dest) and os.path.getsize(dest) > 0:
        return open(dest, "rb").read(), "cached"
    wait = 1.0 - (time.time() - last[0])
    if wait > 0: time.sleep(wait)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            data = r.read()
        status = "200"
    except Exception as e:
        last[0] = time.time()
        return None, str(e)
    last[0] = time.time()
    with open(dest, "wb") as f: f.write(data)
    return data, status

class P(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.links = []   # (href, text, heading)
        self.cur = None; self.buf = []; self.heading = None; self.in_h = False; self.hbuf = []
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "a" and a.get("href"):
            self.cur = a["href"]; self.buf = []
        if tag in ("h1","h2","h3","h4"):
            self.in_h = True; self.hbuf = []
    def handle_endtag(self, tag):
        if tag == "a" and self.cur is not None:
            self.links.append((self.cur, " ".join("".join(self.buf).split()), self.heading))
            self.cur = None
        if tag in ("h1","h2","h3","h4") and self.in_h:
            self.heading = " ".join("".join(self.hbuf).split()); self.in_h = False
    def handle_data(self, d):
        if self.cur is not None: self.buf.append(d)
        if self.in_h: self.hbuf.append(d)

def main():
    os.makedirs(PAGES, exist_ok=True)
    queue = ["vp.html"]; seen = set(); pages = {}; models = {}; failed = {}
    while queue:
        page = queue.pop(0)
        if page in seen: continue
        seen.add(page)
        data, st = fetch(urllib.parse.urljoin(BASE, page), os.path.join(PAGES, page.replace("/", "__")))
        if data is None:
            failed[page] = st; continue
        p = P(); p.feed(data.decode("utf-8", "replace"))
        title = p.heading
        pages[page] = title
        for href, text, heading in p.links:
            u = urllib.parse.urljoin(BASE + page, href)
            if not u.startswith(BASE): continue
            rel = urllib.parse.unquote(u[len(BASE):]).split("#")[0]
            if not rel: continue
            low = rel.lower()
            if low.endswith(".html") or low.endswith(".htm"):
                if "/" not in rel and rel not in seen: queue.append(rel)
            elif low.endswith(".wrl"):
                m = models.setdefault(rel, {"path": rel, "names": [], "listed_on": []})
                if text and text not in m["names"]: m["names"].append(text)
                m["listed_on"].append({"page": page, "heading": heading, "text": text})
    out = {"pages": pages, "failed_pages": failed, "models": list(models.values())}
    json.dump(out, open(os.path.join(ROOT, "crawl.json"), "w"), indent=1)
    print("pages:", len(pages), "failed:", failed, "models:", len(models))

if __name__ == "__main__":
    main()
