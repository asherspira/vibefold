#!/usr/bin/env python3
"""Convert Hart Virtual Polyhedra VRML files (raw/) to integer-scaled JSON (json/).

Pipeline per model:
  parse VRML -> merge IndexedFaceSets (apply Transforms, dedupe vertices) -> centre at vertex centroid
  -> look for a rotation + uniform scale putting all vertices on the integer lattice
  -> otherwise keep original orientation and choose an interpretable fallback scale.
"""
import os, sys, json, math, glob, re, itertools, collections
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import vrml_parse as vp
import scaling as sc

RAW = os.path.join(ROOT, "raw")
OUT = os.path.join(ROOT, "json")
BASE = "https://www.georgehart.com/virtual-polyhedra/"
PHI = (1 + 5 ** 0.5) / 2
ATTRIBUTION = ("George W. Hart, Virtual Polyhedra (1996-2000, 2024), https://www.georgehart.com/virtual-polyhedra/ . "
               "Individual VRML files may be reproduced and used for any noncommercial purposes "
               "(https://www.georgehart.com/virtual-polyhedra/copyright.html).")

SRC_TOL = 1.5e-5     # absolute tolerance in source units (files carry ~6 significant digits)

# ---------------------------------------------------------------- metadata

INDEX_PAGES = [
    ('platonic-index.html', 'Platonic Solids'),
    ('kepler-poinsot-index.html', 'Kepler-Poinsot Polyhedra'),
    ('archimedean-index.html', 'Archimedean Polyhedra'),
    ('prisms-index.html', 'Prisms and Anti-Prisms'),
    ('archimedean-duals-index.html', 'Archimedean Duals'),
    ('quasi-regular-index.html', 'Quasi-Regular Polyhedra'),
    ('johnson-index.html', 'Johnson Solids'),
    ('pyramids-index.html', 'Pyramids, Dipyramids, and Trapezohedra'),
    ('compounds-index.html', 'Compound Polyhedra'),
    ('stellations-index.html', 'Stellated Polyhedra'),
    ('compound-cubes-index.html', 'Compounds of Cubes'),
    ('deltahedra-index.html', 'Convex Deltahedra'),
    ('zonohedra-index.html', 'Zonohedra'),
    ('uniform-index.html', 'Uniform Polyhedra'),
    ('uniform-compounds-index.html', 'Uniform Compounds of Uniform Polyhedra'),
    ('stellations-icosahedron-index.html', 'Stellations of the Icosahedron'),
    ('srtc-index.html', 'Stellations of the Rhombic Triacontahedron'),
]

def slugify(path):
    s = path[:-4] if path.endswith('.wrl') else path
    s = s.replace('/', '__')
    s = s.replace("'", "")
    s = re.sub(r'[^A-Za-z0-9._()-]+', '_', s)
    return s

def metadata():
    crawl = json.load(open(os.path.join(ROOT, "crawl.json")))
    meta = {}
    for m in crawl["models"]:
        path = m["path"]
        pages = [l["page"] for l in m["listed_on"]]
        cat = None
        for p, label in INDEX_PAGES:
            if p in pages:
                cat = label; break
        if cat is None:
            top = path.split('/')[0]
            if top == 'sculpture': cat = 'Sculpture (linked from the site)'
            elif top == 'netlibtrouble': cat = 'Netlib comparison models'
            else:
                # first listing page that is not the alphabetic list
                for l in m["listed_on"]:
                    if l["page"] != 'alphabetic-list.html':
                        cat = (l["heading"] or l["page"].replace('.html', '')).strip(); break
                if cat is None: cat = 'Other'
        # name: alphabetic list text first, else most common non-empty link text, else title later
        name = None
        for l in m["listed_on"]:
            if l["page"] == 'alphabetic-list.html' and l["text"]:
                name = l["text"]; break
        if not name:
            texts = [l["text"] for l in m["listed_on"] if l["text"] and not l["text"].startswith('#')]
            if texts:
                name = collections.Counter(texts).most_common(1)[0][0]
        meta[path] = {"name": name, "category": cat, "listed_on": sorted(set(pages))}
    return meta

# ---------------------------------------------------------------- topology

def edge_list(faces):
    E = collections.Counter()
    for f in faces:
        for a, b in zip(f, f[1:] + f[:1]):
            E[(min(a, b), max(a, b))] += 1
    return E

def topology(nv, faces):
    E = edge_list(faces)
    used = set(i for f in faces for i in f)
    V = len(used)
    res = {"V": V, "E": len(E), "F": len(faces),
           "isolated_vertices": nv - V,
           "edges_shared_by_2_faces": sum(1 for c in E.values() if c == 2),
           "boundary_edges": sum(1 for c in E.values() if c == 1),
           "edges_shared_by_3plus": sum(1 for c in E.values() if c > 2)}
    res["euler"] = V - len(E) + len(faces)
    res["closed_manifold"] = res["boundary_edges"] == 0 and res["edges_shared_by_3plus"] == 0 and len(faces) > 0
    # connected components via shared edges
    parent = list(range(len(faces)))
    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]; x = parent[x]
        return x
    byedge = collections.defaultdict(list)
    for fi, f in enumerate(faces):
        for a, b in zip(f, f[1:] + f[:1]):
            byedge[(min(a, b), max(a, b))].append(fi)
    for lst in byedge.values():
        for o in lst[1:]:
            ra, rb = find(lst[0]), find(o)
            if ra != rb: parent[ra] = rb
    comps = collections.defaultdict(list)
    for fi in range(len(faces)):
        comps[find(fi)].append(fi)
    res["edge_connected_components"] = len(comps)
    return res, list(comps.values())

def signed_volume(V, faces):
    vol = 0.0
    for f in faces:
        for i in range(1, len(f) - 1):
            vol += np.dot(V[f[0]], np.cross(V[f[i]], V[f[i + 1]])) / 6.0
    return vol

# ---------------------------------------------------------------- integer search

def perp_basis(z):
    tmp = np.array([1.0, 0, 0]) if abs(z[0]) < 0.9 else np.array([0, 1.0, 0])
    e1 = np.cross(z, tmp); e1 /= np.linalg.norm(e1)
    e2 = np.cross(z, e1)
    return e1, e2

def candidate_z_dirs(Vc, faces):
    axes = [np.array(a, float) for a in np.eye(3)]
    groups = [axes, list(sc.symmetry_axes(Vc, faces)),
              sc.unique_dirs([sc.face_normal(Vc, f) for f in faces]),
              sc.unique_dirs(list(Vc))]
    # edge directions and edge-midpoint directions
    E = set()
    for f in faces:
        for a, b in zip(f, f[1:] + f[:1]):
            E.add((min(a, b), max(a, b)))
    groups.append(sc.unique_dirs([Vc[b] - Vc[a] for a, b in E]))
    groups.append(sc.unique_dirs([Vc[a] + Vc[b] for a, b in E]))
    ud = []
    for g in groups:
        for d in g:
            if len(ud) >= 48: break
            if not any(np.linalg.norm(d - e) < 1e-4 or np.linalg.norm(d + e) < 1e-4 for e in ud):
                ud.append(np.asarray(d, float))
    return ud

def integer_search(Vc, faces, tol_src=SRC_TOL, max_m=8, max_sq=200, max_coord=30):
    """Find rotation R and scale s so that s * R * v is integral for all vertices.
    Returns list of solutions dicts."""
    sols = []
    ext = np.max(np.abs(Vc))
    for z in candidate_z_dirs(Vc, faces):
        e1, e2 = perp_basis(z)
        zc = Vc @ z; uc = Vc @ e1; vc = Vc @ e2
        rho2 = uc ** 2 + vc ** 2
        cands = set()
        zv = np.unique(np.round(np.abs(zc[np.abs(zc) > 1e-7 * ext]), 9))
        for v in zv:
            for m in range(1, max_m + 1):
                cands.add(m / v)
        rv = np.unique(np.round(rho2[rho2 > 1e-12 * ext * ext], 9))
        for r2 in rv:
            for N in range(1, max_sq + 1):
                cands.add(math.sqrt(N / r2))
        if len(zv) == 0:
            continue
        S = np.array(sorted(cands))
        if S.size == 0: continue
        Z = S[:, None] * zc[None, :]
        ok = np.max(np.abs(Z), axis=1) <= max_coord
        ok &= np.max(np.abs(Z - np.round(Z)), axis=1) <= tol_src * np.maximum(S, 1.0)
        R2 = (S ** 2)[:, None] * rho2[None, :]
        rmax = np.max(np.sqrt(np.maximum(R2, 0)), axis=1)
        ok &= np.max(np.abs(R2 - np.round(R2)), axis=1) <= 4 * tol_src * np.maximum(S, 1.0) * np.maximum(rmax, 1.0)
        idx = np.where(rho2 > 1e-10 * ext * ext)[0]
        if len(idx) == 0: continue
        k = idx[np.argmax(rho2[idx])]
        for si in np.where(ok)[0]:
            s = S[si]
            N = int(round(R2[si, k]))
            if N <= 0: continue
            lim = int(math.isqrt(N)) + 1
            for m in range(-lim, lim + 1):
                for n in range(-lim, lim + 1):
                    if m * m + n * n != N: continue
                    th = math.atan2(n, m) - math.atan2(vc[k], uc[k])
                    c, sn = math.cos(th), math.sin(th)
                    X = c * uc - sn * vc; Y = sn * uc + c * vc
                    P = np.stack([X * s, Y * s, zc * s], axis=1)
                    err = np.max(np.abs(P - np.round(P)))
                    if err <= tol_src * max(s, 1.0):
                        Ri = np.round(P).astype(int)
                        g = np.gcd.reduce(np.abs(Ri.ravel()))
                        xr = c * e1 - sn * e2; yr = sn * e1 + c * e2
                        Rm = np.vstack([xr, yr, z])
                        sols.append({"max": int(np.abs(Ri).max()), "scale": float(s), "err": float(err),
                                     "coords": Ri, "R": Rm, "gcd": int(g)})
    return sols

def divisions_ok(sol):
    return sol["gcd"] == 1

# ---------------------------------------------------------------- fallback scaling

def edge_lengths(V, faces, lines):
    E = set(edge_list(faces).keys())
    for a, b in lines:
        E.add((min(a, b), max(a, b)))
    return np.array([np.linalg.norm(V[a] - V[b]) for a, b in E]) if E else np.array([])

def canonical_alignments(Vc, faces):
    """Rotations whose coordinate axes are symmetry axes / face normals (for nicer irrational coordinates)."""
    rots = [np.eye(3)]
    dirs = candidate_z_dirs(Vc, faces)[:24]
    for z in dirs:
        for x0 in dirs:
            x = x0 - np.dot(x0, z) * z
            if np.linalg.norm(x) < 1e-3: continue
            x /= np.linalg.norm(x)
            y = np.cross(z, x)
            rots.append(np.vstack([x, y, z]))
    return rots

def simplicity(X, tol):
    a = np.abs(X[np.abs(X) > tol])
    zeros = int(np.sum(np.abs(X) <= tol))
    distinct = len(np.unique(np.round(a / max(np.max(np.abs(X)), 1e-12), 4)))
    return (-zeros, distinct)

# ---------------------------------------------------------------- exact hints

CONSTS = [("\u03c6", PHI), ("\u221a2", math.sqrt(2)), ("\u221a3", math.sqrt(3)), ("\u221a5", math.sqrt(5)),
          ("\u221a6", math.sqrt(6)), ("1/\u03c6", 1 / PHI), ("\u03c6\u00b2", PHI ** 2), ("\u221a(2+\u03c6)", math.sqrt(2 + PHI))]

def exact_hint(X, tol):
    """Describe distinct |coordinate| values relative to the smallest nonzero one, if they match simple constants."""
    vals = np.unique(np.round(np.abs(X[np.abs(X) > tol]), 6))
    if len(vals) == 0: return None
    base = vals[0]
    ratios = {}
    unknown = []
    for v in vals:
        r = v / base
        hit = None
        if abs(r - round(r)) <= tol / base * 2 + 1e-6:
            hit = str(int(round(r)))
        else:
            for name, c in CONSTS:
                for p in range(1, 7):
                    for q in range(1, 7):
                        if abs(r - c * p / q) <= 2e-5 * max(1, r):
                            hit = ("" if p == 1 else f"{p}") + name + ("" if q == 1 else f"/{q}")
                            break
                        if abs(r - (p / q) / c) <= 2e-5 * max(1, r):
                            hit = ("" if p == 1 else f"{p}") + "/" + ("" if q == 1 else f"{q}") + "/" + name
                            break
                    if hit: break
        if hit is None:
            unknown.append(round(float(r), 6))
        ratios[f"{v:.6g}"] = hit
    return {"reference": "smallest nonzero |coordinate|", "ratios": ratios, "unrecognised_ratios": unknown}

# ---------------------------------------------------------------- main conversion

def fmt_num(x, integer):
    if integer:
        return int(x)
    x = float(x)
    if abs(x) < 5e-7: return 0.0
    return round(x, 6)

def convert_one(path, rel, meta):
    d = vp.load(path)
    geoms = d["geometries"]
    notes = list(d["notes"])
    # dedupe tolerance relative to model size
    allpts = np.vstack([g["points"] for g in geoms if len(g["points"])]) if any(len(g["points"]) for g in geoms) else np.zeros((0, 3))
    ext0 = float(np.max(np.abs(allpts))) if len(allpts) else 1.0
    V, faces, face_part, face_color, parts, lines = sc.assemble(geoms, tol=2e-4 * max(ext0, 1e-9))
    info = {"notes": notes}
    if len(V) == 0:
        raise ValueError("no vertices found")
    centroid = V.mean(0)
    Vc = V - centroid
    ext = float(np.max(np.linalg.norm(Vc, axis=1)))
    has_faces = len(faces) > 0

    sols = integer_search(Vc, faces) if len(V) <= 400 else []
    sols = [s for s in sols if s["gcd"] == 1]
    chosen = None
    if sols:
        def key(s):
            ang = sc.rotation_angle(s["R"])
            return (s["max"], round(ang, 3), s["err"])
        sols.sort(key=key)
        chosen = sols[0]

    rotation = np.eye(3)
    if chosen is not None:
        rotation = chosen["R"]
        X = Vc @ rotation.T
        s = chosen["scale"]
        Y = X * s
        I = np.round(Y).astype(int)
        max_err = float(np.max(np.abs(Y - I)))
        verts_out = I
        integer = True
        scale_info = {"factor": s, "method": "integer lattice: rotation aligning the model to a coordinate frame + uniform scale",
                      "integer": True, "max_error": max_err,
                      "max_abs_coordinate": int(np.abs(I).max())}
    else:
        X = Vc.copy()
        L = edge_lengths(Vc, faces, lines)
        s = None
        method = None
        if len(L):
            lmin = float(L.min())
            # equal edges? -> shortest edge = 1 ; otherwise smallest edge = 1 anyway
            s = 1.0 / lmin
            method = "fallback (no integer embedding found): shortest edge scaled to 1, original orientation"
        else:
            s = 1.0 / ext
            method = "fallback: circumradius scaled to 1"
        Y = X * s
        integer = False
        verts_out = Y
        max_err = 0.0
        scale_info = {"factor": s, "method": method, "integer": False, "max_error": None}
        if len(L):
            scale_info["edge_lengths_after_scaling"] = sorted(set(np.round(L * s, 5).tolist()))[:12]
        hint = exact_hint(Y, 1e-4 * max(1.0, np.max(np.abs(Y))))
        if hint: scale_info["exact_hint"] = hint

    rotated = bool(np.max(np.abs(rotation - np.eye(3))) > 1e-9)
    ang = sc.rotation_angle(rotation)
    orient = {"rotated": rotated, "rotation_angle_deg": round(ang, 4),
              "rotation_matrix_rows": [[round(float(x), 9) for x in row] for row in rotation],
              "note": "rows are the new coordinate axes expressed in the source frame; applied after centring"}

    # output geometry
    vertices = [[fmt_num(c, integer) for c in v] for v in verts_out]
    topo, comps = topology(len(V), faces) if has_faces else ({}, [])

    out = {
        "name": meta.get("name") or d.get("title") or os.path.basename(rel),
        "slug": slugify(rel),
        "category": meta.get("category"),
        "source_url": BASE + rel[:-4] + ".vrml",
        "source_link_as_listed": BASE + rel,
        "vrml_title": d.get("title"),
        "vrml_version": d["header"],
        "vertices": vertices,
        "faces": faces,
        "scale": scale_info,
        "orientation": orient,
        "centering": {"original_vertex_centroid": [round(float(c), 7) for c in centroid],
                      "was_origin_centred": bool(np.max(np.abs(centroid)) < 1e-4 * max(ext, 1e-9))},
        "attribution": ATTRIBUTION,
    }
    if lines and not has_faces:
        out["edges"] = [[int(a), int(b)] for a, b in sorted(set((min(a, b), max(a, b)) for a, b in lines))]
        out["notes"] = ["edge-only model (IndexedLineSet, no faces)"]
    if len(parts) > 1:
        out["parts"] = [{"part": p["part"], "color": None if p["color"] is None else [round(float(c), 4) for c in p["color"]],
                         "faces": p["faces"]} for p in parts]
    if face_color and len(set(tuple(c) if c else None for c in face_color)) > 1:
        out["face_colors"] = [None if c is None else [round(float(c), 4) for c in c] for c in face_color]
    if topo:
        out["topology"] = topo
        if len(comps) > 1:
            out["components"] = comps
    if notes:
        out.setdefault("notes", []).extend(notes)
    out["listed_on"] = meta.get("listed_on", [])
    return out

def main():
    os.makedirs(OUT, exist_ok=True)
    meta = metadata()
    index = []
    failures = []
    files = sorted(glob.glob(os.path.join(RAW, "*", "*.vrml")))
    only = sys.argv[1:] 
    for path in files:
        rel = os.path.relpath(path, RAW)[:-5] + ".wrl"
        if only and not any(o in rel for o in only): continue
        m = meta.get(rel, {})
        try:
            out = convert_one(path, rel, m)
        except Exception as e:
            failures.append({"path": rel, "error": repr(e)})
            continue
        fn = out["slug"] + ".json"
        with open(os.path.join(OUT, fn), "w") as f:
            json.dump(out, f, indent=1, ensure_ascii=False)
        index.append({"slug": out["slug"], "name": out["name"], "category": out["category"], "file": fn,
                      "source_url": out["source_url"], "vertices": len(out["vertices"]), "faces": len(out["faces"]),
                      "integer": out["scale"]["integer"], "scale_factor": out["scale"]["factor"],
                      "rotated": out["orientation"]["rotated"]})
    json.dump({"count": len(index), "models": index, "failures": failures}, open(os.path.join(OUT, "index.json"), "w"), indent=1, ensure_ascii=False)
    print("converted", len(index), "failures", len(failures))
    for f in failures: print(f)

if __name__ == "__main__":
    main()
