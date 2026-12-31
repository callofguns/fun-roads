"""Score New Hampshire roads from an OpenStreetMap extract.

usage: build_roads.py filtered.osm.pbf nh.geojson data/roads.json
"""
import json
import math
import re
import sys
from collections import Counter, defaultdict

import numpy as np
import osmium
import shapely
from pyproj import Transformer
from shapely.geometry import LineString, shape

import scoring as s

CANDIDATES = {"trunk", "primary", "secondary", "tertiary", "unclassified"}
JUNCTION_ROADS = CANDIDATES | {"residential"}
PAVED = {"asphalt", "paved", "concrete", "chipseal", "concrete:plates", "metal", "metal_grid", "wood"}
MIN_KM = 3.0
KEEP_TOP = 0.35  # share of road length whose blended value counts as interesting
WATER_M, VIEW_M, PEAK_M = 120, 500, 2500

to_m = Transformer.from_crs(4326, 32619, always_xy=True).transform
to_deg = Transformer.from_crs(32619, 4326, always_xy=True).transform


def project(geom):
    return shapely.transform(geom, lambda c: np.c_[to_m(c[:, 0], c[:, 1])])


def usable(t):
    """Paved, public, and not one half of a divided road."""
    cls = t.get("highway")
    if cls not in CANDIDATES or t.get("area") == "yes":
        return False
    if any(t.get(k) in {"no", "private", "customers", "permit"} for k in ("access", "vehicle", "motor_vehicle", "motorcar")):
        return False
    surface = t.get("surface")
    # Untagged minor roads here are often dirt, so only trust an explicit tag.
    return surface in PAVED if surface or cls == "unclassified" else True


def mph(t):
    m = re.match(r"^(\d+)( mph)?$", t.get("maxspeed", ""))
    if not m:
        return s.CLASS_MPH[t["highway"]]
    return int(m[1]) if m[2] else int(m[1]) * 0.621


def read(path):
    roads, uses, stops = [], Counter(), set()
    points = {"viewpoint": [], "peak": [], "place": []}
    areas = {"water": [], "wood": [], "protected": [], "urban": []}
    wkb = osmium.geom.WKBFactory()

    def add_area(kind, o):
        try:
            areas[kind].append(shapely.from_wkb(wkb.create_multipolygon(o)))
        except (RuntimeError, osmium.InvalidLocationError):
            pass  # broken or clipped outline

    for o in osmium.FileProcessor(path).with_locations().with_areas():
        t = o.tags
        if o.is_node():
            if t.get("highway") in {"stop", "traffic_signals"}:
                stops.add(o.id)
            xy = (o.lon, o.lat)
            if t.get("tourism") == "viewpoint":
                points["viewpoint"].append(xy)
            if t.get("natural") == "peak":
                points["peak"].append(xy)
            if t.get("place") in {"city", "town", "village"} and "name" in t:
                points["place"].append((*xy, t["name"]))
        elif o.is_way():
            if t.get("highway") in JUNCTION_ROADS:
                nodes = [(n.ref, n.lon, n.lat) for n in o.nodes if n.location.valid()]
                if len(nodes) < 2:
                    continue
                # Ends count once, middles twice: a plain join of two ways totals 2.
                for i, n in enumerate(nodes):
                    uses[n[0]] += 1 if i in (0, len(nodes) - 1) else 2
                if usable(t):
                    roads.append((dict(t), nodes))
            elif t.get("waterway") == "river" or t.get("natural") == "coastline":
                xy = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
                if len(xy) > 1:
                    areas["water"].append(LineString(xy))
        elif o.is_area():
            if t.get("natural") == "water":
                add_area("water", o)
            if t.get("natural") == "wood" or t.get("landuse") == "forest":
                add_area("wood", o)
            if t.get("boundary") in {"protected_area", "national_park"} or t.get("leisure") == "nature_reserve":
                add_area("protected", o)
            if t.get("landuse") in {"residential", "commercial", "industrial", "retail"}:
                add_area("urban", o)
    areas = {k: [project(g) for g in v] for k, v in areas.items()}
    # Ponds under 2 ha rarely make a view.
    areas["water"] = [g for g in areas["water"] if g.geom_type == "LineString" or g.area > 20_000]
    return roads, uses, stops, points, areas


def groups(roads):
    """Ways that belong to one road: by route number, otherwise by name."""
    out = defaultdict(list)
    for t, nodes in roads:
        xy = np.c_[to_m([n[1] for n in nodes], [n[2] for n in nodes])]
        length = np.hypot(*np.diff(xy, axis=0).T).sum()
        # Long one-way pieces are divided highway; short ones are junction islands.
        if t.get("oneway") in {"yes", "-1"} and t.get("junction") != "roundabout" and length > 250:
            continue
        way = (t, [n[0] for n in nodes], xy)
        refs = [r.strip() for r in t.get("ref", "").split(";") if r.strip()]
        for key in [("ref", r) for r in refs] or [("name", t["name"])] if refs or "name" in t else []:
            out[key].append(way)
    return out


def chains(ways):
    """Join ways end to end, going straight on where a road forks."""
    ends = Counter(n for _, ids, _ in ways for n in (ids[0], ids[-1]))
    parts = []
    for t, ids, xy in ways:
        cuts = [0] + [i for i in range(1, len(ids) - 1) if ends[ids[i]]] + [len(ids) - 1]
        parts += [(t, ids[a : b + 1], xy[a : b + 1]) for a, b in zip(cuts, cuts[1:])]

    at = defaultdict(list)
    for i, (_, ids, xy) in enumerate(parts):
        for end in (0, 1):
            a, b = (xy[0], xy[1]) if end == 0 else (xy[-1], xy[-2])
            at[ids[0] if end == 0 else ids[-1]].append((i, end, math.atan2(*(b - a)[::-1])))
    link = {}
    for touching in at.values():
        pairs = []
        for x in range(len(touching)):
            for y in range(x + 1, len(touching)):
                (i, e, a), (j, f, b) = touching[x], touching[y]
                if i != j:
                    bend = abs(math.pi - abs((a - b + math.pi) % (2 * math.pi) - math.pi))
                    pairs.append((bend, (i, e), (j, f)))
        for bend, p, q in sorted(pairs):
            if p not in link and q not in link and bend < math.radians(120):
                link[p], link[q] = q, p

    seen, out = set(), []
    # Real ends first, then whatever is left is a loop.
    starts = [(i, e) for i in range(len(parts)) for e in (0, 1) if (i, e) not in link]
    for start in starts + [(i, 0) for i in range(len(parts))]:
        chain, here = [], start
        while here is not None and here[0] not in seen:
            i, entered = here
            seen.add(i)
            t, ids, xy = parts[i]
            chain.append((t, ids, xy) if entered == 0 else (t, ids[::-1], xy[::-1]))
            here = link.get((i, 1 - entered))
        if chain:
            out.append(chain)
    return out


class Places:
    def __init__(self, points, areas, state):
        self.trees = {k: shapely.STRtree(v) for k, v in areas.items()}
        for k in ("viewpoint", "peak"):
            self.trees[k] = shapely.STRtree(shapely.points(np.c_[to_m(*np.array(points[k]).T)]))
        self.names = [p[2] for p in points["place"]]
        self.towns = shapely.STRtree(shapely.points(np.c_[to_m([p[0] for p in points["place"]], [p[1] for p in points["place"]])]))
        self.state = state
        shapely.prepare(self.state)

    def near(self, kind, pts, metres):
        hits = np.zeros(len(pts), int)
        kwargs = {"predicate": "dwithin", "distance": metres} if metres else {"predicate": "intersects"}
        np.add.at(hits, self.trees[kind].query(pts, **kwargs)[0], 1)
        return hits

    def town(self, pt):
        return self.names[self.towns.nearest(pt)]


def measure(chain, uses, stops, places):
    """Every per-point value for one continuous road."""
    xy = np.vstack([chain[0][2]] + [c[2][1:] for c in chain[1:]])
    ids = list(chain[0][1]) + [n for c in chain[1:] for n in c[1][1:]]
    node_at = np.r_[0, np.cumsum(np.hypot(*np.diff(xy, axis=0).T))]
    if node_at[-1] < MIN_KM * 1000:
        return None
    pts, at = s.resample(xy)
    n = len(pts)
    way_end = np.cumsum([np.hypot(*np.diff(c[2], axis=0).T).sum() for c in chain])
    way = np.minimum(np.searchsorted(way_end, at), len(chain) - 1)
    tags = [chain[w][0] for w in way]

    def mark(dists, reach):
        m = np.zeros(n, bool)
        for d in dists:
            m |= np.abs(at - d) <= reach
        return m

    corners = s.corner_distances(xy)
    halts = np.r_[[d for d, i in zip(node_at, ids) if i in stops], corners]
    junction = np.zeros(n)
    for d, i in zip(node_at, ids):
        if uses[i] > 2:
            junction[min(int(d / s.STEP), n - 1)] += 1
    r = s.radii(pts)
    geo = shapely.points(pts)
    near = places.near
    r = np.where(mark(corners, 75), np.inf, r)
    curves = s.curve_credit(r)
    scenery = s.scenery_credit(
        near("water", geo, WATER_M) > 0, near("protected", geo, 0) > 0, near("wood", geo, 0) > 0,
        near("viewpoint", geo, VIEW_M) > 0, near("peak", geo, PEAK_M),
    )
    quiet = s.quiet_credit(
        [t["highway"] for t in tags], near("urban", geo, 0) > 0,
        s.smooth(junction, 400) * 1000 / s.STEP, mark(halts, 200),
    )
    return {
        "pts": pts, "geo": geo, "tags": tags, "r": r, "inside": shapely.contains(places.state, geo),
        "curves": curves, "scenery": scenery, "quiet": quiet,
    }


def title(key, tags):
    names = Counter(t["name"] for t in tags if "name" in t)
    name = names.most_common(1)[0][0] if names else None
    # Route numbers identify a long road better than one town's street name.
    if key[0] == "ref" and (not name or names[name] < 0.6 * len(tags)):
        return key[1], None
    return name or key[1], key[1] if key[0] == "ref" else None


def flags(tags):
    out = []
    if any(t.get("toll") == "yes" for t in tags):
        out.append("toll")
    if any("seasonal" in t and t["seasonal"] != "no" or any(k.endswith(":conditional") and k.split(":")[0] in {"access", "vehicle", "motor_vehicle"} for k in t) for t in tags):
        out.append("seasonal")
    return out


def main(osm, boundary, target):
    roads, uses, stops, points, areas = read(osm)
    state = project(shape(json.load(open(boundary))["geometry"]))
    places = Places(points, areas, state)
    measured = []
    for key, ways in groups(roads).items():
        for chain in chains(ways):
            m = measure(chain, uses, stops, places)
            if m and m["inside"].any():
                measured.append((key, m))

    # Put each part on 0-1 against the state's own roads before blending.
    keys = list(s.WEIGHTS)
    top = {k: np.percentile(np.concatenate([s.smooth(m[k], 1000)[m["inside"]] for _, m in measured]), 97) for k in keys}
    for _, m in measured:
        m["value"] = sum(s.WEIGHTS[k] * np.minimum(s.smooth(m[k], 1000) / top[k], 1) for k in keys)
        m["value"][~m["inside"]] = -10  # never cross the state line
    threshold = np.percentile(np.concatenate([m["value"][m["inside"]] for _, m in measured]), 100 * (1 - KEEP_TOP))

    found = []
    for key, m in measured:
        for a, b in s.best_stretches(m["value"], threshold, int(MIN_KM * 1000 / s.STEP)):
            found.append((key, m, a, b, {k: float(m[k][a:b].mean()) for k in keys}))
    # 100 means "among the very best stretches in the state", so leaders stay distinguishable.
    best = {k: np.percentile([f[4][k] for f in found], 99.5) for k in keys}
    scored = [({k: min(100.0, 100 * f[4][k] / best[k]) for k in keys}, f) for f in found]
    found = [(s.overall(score), *f[:4], score) for score, f in scored]
    found.sort(key=lambda f: -f[0])

    out, kept = [], []
    for total, key, m, a, b, score in found:
        line = LineString(m["pts"][a:b])
        # Shared stretches of two route numbers would otherwise appear twice.
        if any(line.intersects(k) and line.intersection(k).length > 0.4 * line.length for k in kept):
            continue
        kept.append(line.buffer(30))
        tags = m["tags"][a:b]
        name, ref = title(key, tags)
        c = shapely.get_coordinates(line.simplify(6))
        lon, lat = to_deg(c[:, 0], c[:, 1])
        out.append({
            "name": name, "ref": ref,
            "from": places.town(m["geo"][a]), "to": places.town(m["geo"][b - 1]),
            "km": round((b - a) * s.STEP / 1000, 1),
            "minutes": round(s.drive_seconds([mph(t) for t in tags], m["r"][a:b]) / 60),
            "score": round(total), **{k: round(v) for k, v in score.items()},
            "surfaceKnown": all("surface" in t for t in tags),
            "flags": flags(tags),
            "line": [[round(x, 5), round(y, 5)] for x, y in zip(lon, lat)],
        })
    for r in out:
        # Stable across rebuilds as long as the road stays put, so ratings can attach to it.
        mid = r["line"][len(r["line"]) // 2]
        slug = re.sub(r"[^a-z0-9]+", "-", f"{r['ref'] or ''} {r['name']}".lower()).strip("-")
        r["id"] = f"{slug}-{mid[1]:.2f}-{-mid[0]:.2f}".replace(".", "")
    assert len({r["id"] for r in out}) == len(out), "duplicate road ids"
    json.dump({"region": "New Hampshire", "attribution": "© OpenStreetMap contributors (ODbL)", "roads": out},
              open(target, "w"), separators=(",", ":"), ensure_ascii=False)
    print(f"{len(measured)} roads measured, {len(out)} stretches kept, {sum(r['km'] for r in out):.0f} km")


if __name__ == "__main__":
    main(*sys.argv[1:])
