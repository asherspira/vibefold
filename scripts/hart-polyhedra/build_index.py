#!/usr/bin/env python3
"""Build json/index.json + ATTRIBUTION.md + stats from schema-2 per-model files; sanity-check each."""
import os, json, glob, collections, sys
sys.path.insert(0, os.path.dirname(__file__)); import convert as cv
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = os.path.join(ROOT, "json")
models, problems = [], []
for fn in sorted(glob.glob(os.path.join(OUT, "*.json"))):
    if fn.endswith("index.json"): continue
    d = json.load(open(fn))
    if d.get("schema") != 2: problems.append((d.get("slug", fn), "old schema")); continue
    V, F = d["vertices"], d.get("faces", [])
    nv = len(V)
    if nv == 0: problems.append((d["slug"], "no vertices"))
    if any(i < 0 or i >= nv for f in F for i in f): problems.append((d["slug"], "bad face index"))
    if not d.get("attribution") or not d.get("source_url"): problems.append((d["slug"], "missing attribution"))
    if d["integer"] and any(abs(c - round(c)) > 1e-9 for v in V for c in v): problems.append((d["slug"], "non-integer coords"))
    T = d.get("topology", {}); G = d.get("glue", {})
    flags = []
    if not F: flags.append("no-faces")
    if T.get("boundary_edges", 0): flags.append("open-surface")
    if T.get("edges_shared_by_3plus", 0): flags.append("non-manifold-edges")
    if T.get("isolated_vertices", 0): flags.append("isolated-vertices")
    if T.get("edge_connected_components", 1) > 1: flags.append("multiple-components")
    if d["scale"].get("integer_search") == "timeout": flags.append("integer-search-timeout")
    if d["glueMode"] == "approximate": flags.append("approximate-glue")
    major = {"no-faces", "open-surface", "non-manifold-edges"}
    sev = "major" if major & set(flags) else ("minor" if flags else "ok")
    quality = {
        "grid": "integer" if d["integer"] else "scaled",
        "grid_note": ("all vertices on whole-number coordinates (max |coord| %d)" % d["scale"].get("max_abs_coordinate", 0)) if d["integer"]
                     else "not on an integer grid (coordinates irrational or no fit found); scaled so shortest edge = 1",
        "glue": d["glueMode"],
        "glue_note": {"mirror-xy": "exact: has a mirror plane, rotated onto z=0; standard XY flip is correct",
                      "radial-star": "no mirror plane but star-shaped from the centre; needs radial (sphere) gluing",
                      "approximate": "no mirror plane and not star-shaped; gluing will be imperfect"}[d["glueMode"]],
        "mirror_planes": G.get("mirror_planes_found", 0),
        "flags": flags, "severity": sev,
        "components": T.get("edge_connected_components"), "boundary_edges": T.get("boundary_edges", 0),
        "non_manifold_edges": T.get("edges_shared_by_3plus", 0),
    }
    if d.get("quality") != quality:
        d["quality"] = quality
        json.dump(d, open(fn + ".tmp", "w"), indent=1, ensure_ascii=False); os.replace(fn + ".tmp", fn)
    models.append({"quality": quality, "slug": d["slug"], "name": d["name"], "category": d.get("category"), "file": os.path.basename(fn),
                   "source_url": d["source_url"], "vertices": nv, "faces": len(F), "integer": d["integer"],
                   "glueMode": d["glueMode"], "closed": d.get("closed"), "manifold": d.get("manifold")})
retry = json.load(open(os.path.join(ROOT, "download_retry_log.json"))) if os.path.exists(os.path.join(ROOT, "download_retry_log.json")) else None
index = {"schema": 2, "count": len(models),
         "attribution": {"author": "George W. Hart", "collection": "Virtual Polyhedra",
                         "url": "https://www.georgehart.com/virtual-polyhedra/vp.html",
                         "terms_url": "https://www.georgehart.com/virtual-polyhedra/copyright.html",
                         "terms": "Individual VRML files may be reproduced and used for any noncommercial purposes.",
                         "notice": cv.ATTRIBUTION,
                         "derived": "Geometry converted from Hart's VRML files (centred, rotated, uniformly scaled). No text or images from the site are included."},
         "summary": {
             "integer_grid": sorted(m["slug"] for m in models if m["integer"]),
             "needs_radial_glue": sorted(m["slug"] for m in models if m["glueMode"] == "radial-star"),
             "needs_approximate_glue": sorted(m["slug"] for m in models if m["glueMode"] == "approximate"),
             "quality_major": sorted(m["slug"] for m in models if m["quality"]["severity"] == "major"),
             "quality_minor": sorted(m["slug"] for m in models if m["quality"]["severity"] == "minor"),
             "flag_legend": {"no-faces": "edges/points only (wireframe); no surface for an SDF",
                             "open-surface": "has boundary edges (holes); inside/outside is ill-defined",
                             "non-manifold-edges": "edges shared by 3+ faces (self-touching or overlapping parts)",
                             "isolated-vertices": "vertices not used by any face",
                             "multiple-components": "several separate pieces (e.g. compounds)",
                             "integer-search-timeout": "integer-grid search gave up; may still have an integer embedding",
                             "approximate-glue": "wormhole gluing will be imperfect"}},
         "models": models}
json.dump(index, open(os.path.join(OUT, "index.json"), "w"), indent=1, ensure_ascii=False)
open(os.path.join(ROOT, "ATTRIBUTION.md"), "w").write(f"""# Attribution

The polyhedron geometry in this folder was converted from the VRML models in
**George W. Hart's _Virtual Polyhedra_** (1996–2000, 2024): https://www.georgehart.com/virtual-polyhedra/vp.html

Hart's copyright page (https://www.georgehart.com/virtual-polyhedra/copyright.html) reserves all rights to the
site's text and 2D images, with an exception for the individual VRML files, which "may be reproduced and used for
any noncommercial purposes."

- Only geometry (vertices, faces, edges) was taken. No text or images from the site are included.
- Each model was centred, rotated and uniformly scaled; where possible onto whole-number coordinates.
- Every model file carries its original `source_url`.
- Use is non-commercial only. Credit: "Polyhedra from George W. Hart's Virtual Polyhedra".

{len(models)} models.
""")
c = collections.Counter
stats = {"count": len(models), "integer": c(m["integer"] for m in models), "glueMode": c(m["glueMode"] for m in models),
         "closed": c(m["closed"] for m in models), "manifold": c(m["manifold"] for m in models),
         "severity": c(m["quality"]["severity"] for m in models),
         "flags": c(f for m in models for f in m["quality"]["flags"]),
         "glue_by_category": {}, "problems": problems}
for m in models: stats["glue_by_category"].setdefault(m["category"], c())[m["glueMode"]] += 1
print(json.dumps(stats, indent=1, default=lambda o: dict(o)))
json.dump(stats, open(os.path.join(ROOT, "stats.json"), "w"), indent=1, default=lambda o: dict(o))
