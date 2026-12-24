#!/usr/bin/env python3
"""Finish conversion of Hart VRML models (raw/) to integer-scaled JSON (json/).

Checkpointed: writes each json/<slug>.json as it goes and skips files that already carry
"schema": SCHEMA. Per-model integer search is capped by a wall-clock deadline (default 4 s).
Usage: python3 finish_convert.py [--force] [--deadline SEC] [substring ...]
"""
import os, sys, json, math, glob, time, collections, traceback
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import vrml_parse as vp
import scaling as sc
import convert as cv
import intlattice as il
import glue

RAW = os.path.join(ROOT, "raw")
OUT = os.path.join(ROOT, "json")
SCHEMA = 2
PHI = (1 + 5 ** 0.5) / 2
SRC_TOL = 1.5e-5

def rel_of(path):
    return os.path.relpath(path, RAW)[:-5] + ".wrl"

def edge_set(faces, lines):
    E = set(cv.edge_list(faces).keys())
    for a, b in lines:
        if a != b: E.add((min(a, b), max(a, b)))
    return sorted(E)

# ------------------------------------------------------------------ hints

CONSTS = [("√2", math.sqrt(2)), ("√3", math.sqrt(3)), ("√5", math.sqrt(5)), ("√6", math.sqrt(6)),
          ("φ", PHI), ("1/φ", 1 / PHI), ("φ²", PHI ** 2), ("√(2+φ)", math.sqrt(2 + PHI)),
          ("√(3+φ)", math.sqrt(3 + PHI))]

def describe_ratio(r, tol):
    if abs(r - round(r)) <= tol:
        return str(int(round(r)))
    best = None
    for name, c in CONSTS:
        for p in range(1, 7):
            for q in range(1, 7):
                for val, txt in ((c * p / q, ("" if p == 1 else str(p)) + name + ("" if q == 1 else f"/{q}")),
                                 ((p / q) / c, ("" if p == 1 else str(p)) + ("" if q == 1 else f"/{q}") + "/" + name)):
                    if abs(r - val) <= tol * max(1.0, r):
                        comp = p + q
                        if best is None or comp < best[0]: best = (comp, txt)
    if best: return best[1]
    # quadratic (a + b sqrt d)/c
    q = sc.hint_quadratic([r], tol)
    t = q[r]
    if t is not None and t[0] <= 14:
        return sc.fmt_quad(t)
    return None

def cluster_values(vals, tol):
    vals = sorted(vals)
    out = []
    for v in vals:
        if out and abs(v - out[-1][-1]) <= tol:
            out[-1].append(v)
        else:
            out.append([v])
    return [float(np.mean(c)) for c in out]

def exact_hint(X, rel_tol=2e-4):
    A = np.abs(X)
    mx = float(A.max()) if A.size else 0
    if mx <= 0: return None
    vals = A[A > 1e-3 * mx].ravel()
    cl = cluster_values(vals, rel_tol * mx)
    if not cl: return None
    base = cl[0]
    ratios = {}
    unrec = []
    names = set()
    for v in cl:
        d = describe_ratio(v / base, rel_tol * 2 * max(1.0, v / base))
        ratios[f"{v:.6g}"] = d
        if d is None: unrec.append(round(v / base, 6))
        else:
            for nm, _ in CONSTS:
                if nm in d: names.add(nm)
    label = None
    if names:
        pretty = {"φ": "golden ratio", "1/φ": "golden ratio", "φ²": "golden ratio"}
        label = ", ".join(sorted(set(pretty.get(n, n) for n in names)))
    elif not unrec:
        label = "rational coordinate ratios"
    return {"reference": "smallest |coordinate| above 0.1% of max", "ratios": ratios,
            "unrecognised_ratios": unrec, "constants": sorted(names), "summary": label}

def choose_fallback_orientation(Vc, faces, edges):
    """Pick an orientation whose coordinates are simple (many zeros, few distinct values, recognisable ratios)."""
    rots = [np.eye(3)]
    try:
        dirs = cv.candidate_z_dirs_nosym(Vc, faces) if hasattr(cv, "candidate_z_dirs_nosym") else None
    except Exception:
        dirs = None
    if dirs is None:
        groups = [[np.eye(3)[i] for i in range(3)],
                  sc.unique_dirs([sc.face_normal(Vc, f) for f in faces]),
                  sc.unique_dirs(list(Vc)),
                  sc.unique_dirs([Vc[a] + Vc[b] for a, b in edges]),
                  sc.unique_dirs([Vc[b] - Vc[a] for a, b in edges])]
        dirs = []
        for g in groups:
            for d in g:
                if len(dirs) >= 20: break
                if not any(np.linalg.norm(d - e) < 1e-4 or np.linalg.norm(d + e) < 1e-4 for e in dirs):
                    dirs.append(np.asarray(d, float))
    for z in dirs:
        for x0 in dirs:
            x = x0 - np.dot(x0, z) * z
            if np.linalg.norm(x) < 1e-3: continue
            x /= np.linalg.norm(x)
            rots.append(np.vstack([x, np.cross(z, x), z]))
    best = None
    ext = np.max(np.linalg.norm(Vc, axis=1))
    for R in rots:
        X = Vc @ R.T
        A = np.abs(X)
        zeros = int(np.sum(A <= 1e-4 * ext))
        vals = A[A > 1e-3 * ext].ravel()
        distinct = len(cluster_values(vals, 2e-4 * ext))
        ang = sc.rotation_angle(R)
        key = (distinct, -zeros, round(ang, 3))
        if best is None or key < best[0]:
            best = (key, R)
    return best[1]

# ------------------------------------------------------------------ orientation helpers

def signed_perm_mapping_to_z(n, tol=1e-5):
    """Signed permutation (proper rotation) taking direction n to +z, if one exists."""
    for M in glue.signed_permutations():
        if np.linalg.norm(M @ n - np.array([0, 0, 1.0])) <= tol:
            return M
    return None

def xy_symmetric(Y, tol):
    W = Y * np.array([1.0, 1.0, -1.0])
    t = glue.Tree(Y)
    return t.max_nn(W) <= tol

# ------------------------------------------------------------------ main per-model

def convert_one(path, rel, meta, deadline_s=4.0):
    d = vp.load(path)
    geoms = d["geometries"]
    notes = list(d["notes"])
    allpts = np.vstack([g["points"] for g in geoms if len(g["points"])]) if any(len(g["points"]) for g in geoms) else np.zeros((0, 3))
    ext0 = float(np.max(np.abs(allpts))) if len(allpts) else 1.0
    V, faces, face_part, face_color, parts, lines = sc.assemble(geoms, tol=2e-4 * max(ext0, 1e-9))
    if len(V) == 0:
        raise ValueError("no vertices found")
    centroid = V.mean(0)
    Vc = V - centroid
    ext = float(np.max(np.linalg.norm(Vc, axis=1)))
    edges = edge_set(faces, lines)
    has_faces = len(faces) > 0

    # ---- integer embedding (time-capped)
    t0 = time.time()
    isol = None; istatus = "none"
    try:
        isol = il.find_integer_embedding(Vc, deadline=time.time() + deadline_s)
        if isol is not None: istatus = "found"
    except TimeoutError:
        istatus = "timeout"
    itime = time.time() - t0

    if isol is not None:
        R = np.array(isol["R"], float)
        s = float(isol["scale"])
        Y = np.round(s * Vc @ R.T).astype(float)
        integer = True
        scale_info = {"factor": s, "integer": True,
                      "method": "integer lattice: rotation + uniform scale putting every centred vertex on whole-number coordinates",
                      "max_error": float(isol["err"]), "max_abs_coordinate": int(np.abs(Y).max())}
    else:
        R = choose_fallback_orientation(Vc, faces, edges)
        X = Vc @ R.T
        L = np.array([np.linalg.norm(Vc[a] - Vc[b]) for a, b in edges]) if edges else np.array([])
        if len(L) and L.min() > 1e-3 * ext:
            s = 1.0 / float(L.min()); method = "fallback (no integer embedding found): shortest edge = 1"
        else:
            s = 1.0 / ext; method = "fallback (no integer embedding found): circumradius = 1"
        if istatus == "timeout":
            method += f" [integer search stopped at {deadline_s:g}s limit]"
        Y = s * X
        integer = False
        scale_info = {"factor": float(s), "integer": False, "method": method, "max_error": None}
        if len(L):
            scale_info["shortest_edge_after_scaling"] = float(L.min() * s)
            scale_info["edge_lengths_after_scaling"] = sorted(set(np.round(L * s, 5).tolist()))[:12]
        scale_info["circumradius_after_scaling"] = float(ext * s)
    scale_info["integer_search"] = istatus
    R_scale = R.copy()

    # ---- mirror planes (in the current oriented frame)
    tol_sym = max(3e-4 * ext * s, 1e-6)
    Yc = Y - Y.mean(0)  # should already be centred; guard
    t1 = time.time()
    planes, ncand = glue.find_mirror_planes(Y, faces, edges, tol_sym)
    glue_info = {"mirror_planes_found": len(planes), "mirror_candidates_tested": ncand}
    R_mirror = np.eye(3)
    aligned = None
    if planes:
        # choose plane: prefer one that can be moved to XY by a signed axis permutation (keeps integers),
        # then the one nearest to the z axis
        best = None
        for n in planes:
            for sgn in (1, -1):
                nn = sgn * n
                sp = signed_perm_mapping_to_z(nn)
                ang = math.degrees(math.acos(max(-1, min(1, float(nn[2])))))
                key = (0 if sp is not None else 1, round(ang, 4))
                if best is None or key < best[0]:
                    best = (key, nn, sp)
        _, n, sp = best
        if integer:
            if sp is not None:
                R_mirror = sp
        else:
            R_mirror = glue.rotation_mapping_to_z(n)
        if integer and sp is None:
            aligned = False
        Y2 = Y @ R_mirror.T
        if integer:
            Y2 = np.round(Y2)
        aligned = bool(xy_symmetric(Y2, tol_sym))
        if aligned:
            Y = Y2
        n_stored = R_mirror @ n
        glue_info["mirror_plane_normal_before_alignment"] = [round(float(c), 9) for c in n]
        glue_info["mirror_to_xy_rotation"] = [[round(float(c), 9) for c in row] for row in glue.rotation_mapping_to_z(n)]
        glue_info["applied_alignment"] = [[round(float(c), 9) for c in row] for row in R_mirror]
        glue_info["alignment_is_signed_axis_permutation"] = bool(sp is not None and np.allclose(np.abs(sp).sum(0), 1) and np.allclose(R_mirror, sp))
        glue_info["vertices_xy_symmetric"] = aligned
        glue_mode = "mirror-xy" if aligned else "mirror-xy"
        if not aligned:
            glue_info["note"] = "mirror plane found but stored integer vertices are not aligned to XY; apply mirror_to_xy_rotation (given in the stored frame) before gluing"
            # the rotation to apply is the one mapping the stored normal to z
            glue_info["mirror_to_xy_rotation"] = [[round(float(c), 9) for c in row] for row in glue.rotation_mapping_to_z(n_stored)]
    else:
        star, sinfo = glue.star_shaped(Y, faces, 500)
        glue_info["star_shaped_test"] = sinfo
        glue_mode = "radial-star" if star else "approximate"
        glue_info["vertices_xy_symmetric"] = False
    glue_info["mirror_search_seconds"] = round(time.time() - t1, 3)
    if not has_faces and glue_mode != "mirror-xy":
        glue_info["note"] = "edge-only model (no faces): radial test not applicable"

    R_total = R_mirror @ R_scale

    # ---- topology
    topo, comps = cv.topology(len(V), faces) if has_faces else ({}, [])
    if has_faces:
        closed = topo["boundary_edges"] == 0
        manifold = topo["boundary_edges"] == 0 and topo["edges_shared_by_3plus"] == 0
        # vertex links: manifold if closed and every edge exactly 2
    else:
        closed = False; manifold = False

    if integer:
        vertices = [[int(round(c)) for c in v] for v in Y]
    else:
        vertices = [[0.0 if abs(float(c)) < 5e-7 else round(float(c), 6) for c in v] for v in Y]
        h = exact_hint(Y)
        if h: scale_info["exact_hint"] = h

    orient = {"rotated": bool(np.max(np.abs(R_total - np.eye(3))) > 1e-9),
              "rotation_angle_deg": round(sc.rotation_angle(R_total), 4),
              "rotation_matrix_rows": [[round(float(x), 9) for x in row] for row in R_total],
              "note": "rows are the new coordinate axes expressed in the source frame; applied after centring"}

    slug = cv.slugify(rel)
    out = {
        "schema": SCHEMA,
        "name": meta.get("name") or d.get("title") or os.path.basename(rel),
        "slug": slug,
        "category": meta.get("category"),
        "source_url": cv.BASE + rel[:-4] + ".vrml",
        "source_link_as_listed": cv.BASE + rel,
        "vrml_title": d.get("title"),
        "vrml_version": d["header"],
        "vertices": vertices,
        "faces": [[int(i) for i in f] for f in faces],
        "integer": integer,
        "scale": scale_info,
        "glueMode": glue_mode,
        "glue": glue_info,
        "closed": bool(closed),
        "manifold": bool(manifold),
        "orientation": orient,
        "centering": {"original_vertex_centroid": [round(float(c), 7) for c in centroid],
                      "was_origin_centred": bool(np.max(np.abs(centroid)) < 1e-4 * max(ext, 1e-9))},
        "attribution": cv.ATTRIBUTION,
    }
    if lines:
        out["edges"] = [[int(a), int(b)] for a, b in sorted(set((min(a, b), max(a, b)) for a, b in lines))]
    if not has_faces:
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
    args = sys.argv[1:]
    force = "--force" in args
    deadline = 4.0
    if "--deadline" in args:
        deadline = float(args[args.index("--deadline") + 1])
    only = [a for i, a in enumerate(args) if not a.startswith("--") and (i == 0 or args[i - 1] != "--deadline")]
    meta = cv.metadata()
    files = sorted(glob.glob(os.path.join(RAW, "*", "*.vrml")))
    done = skipped = failed = 0
    failures = []
    for path in files:
        rel = rel_of(path)
        if only and not any(o in rel for o in only): continue
        slug = cv.slugify(rel)
        fn = os.path.join(OUT, slug + ".json")
        if not force and os.path.exists(fn):
            try:
                if json.load(open(fn)).get("schema") == SCHEMA:
                    skipped += 1; continue
            except Exception:
                pass
        m = dict(meta.get(rel, {}))
        try:
            out = convert_one(path, rel, m, deadline)
        except Exception as e:
            failed += 1
            failures.append({"path": rel, "error": repr(e), "trace": traceback.format_exc()[-600:]})
            print("FAIL", rel, repr(e), flush=True)
            continue
        tmp = fn + ".tmp"
        with open(tmp, "w") as f:
            json.dump(out, f, indent=1, ensure_ascii=False)
        os.replace(tmp, fn)
        done += 1
        print("ok", slug, "int" if out["integer"] else "fb", out["glueMode"], out["scale"]["integer_search"], flush=True)
    json.dump(failures, open(os.path.join(ROOT, "convert_failures.json"), "w"), indent=1)
    print("done", done, "skipped", skipped, "failed", failed, flush=True)

if __name__ == "__main__":
    main()
