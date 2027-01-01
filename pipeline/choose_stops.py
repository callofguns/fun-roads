"""Choose the stops that keep a maps app on each road.

Usage: python pipeline/choose_stops.py work/nh.osm.pbf data/roads.json

Maps apps take the fastest way between stops, which can leave the road. This
tries every road in both directions and saves the fewest in-between stops that
hold the route, as `via`: positions in the road's `line`. Google Maps takes two
at most from a phone browser, as its third is the start of the road, so more are
only saved when two can't hold it.
"""

import heapq
import json
import math
import sys
from itertools import combinations
from multiprocessing import Pool

import osmium
import shapely
from shapely.ops import substring

SPEEDS = {
    "motorway": 105, "trunk": 88, "primary": 75, "secondary": 70, "tertiary": 60, "unclassified": 45, "residential": 40,
    "motorway_link": 60, "trunk_link": 50, "primary_link": 45, "secondary_link": 40, "tertiary_link": 40,
}
UNPAVED = {"gravel", "dirt", "ground", "unpaved", "compacted", "fine_gravel"}
METRES = 111195
SQUASH = math.cos(math.radians(43.7))
# Other routers and traffic differ from this one, so the road must win even when it is this much slower.
MARGIN = 1.3
CANDIDATES = 14


def flat(p):
    return (p[0] * SQUASH * METRES, p[1] * METRES)


def seconds(tags, metres):
    kmh = SPEEDS[tags["highway"]]
    limit = tags.get("maxspeed", "").split()
    if limit and limit[0].isdigit():
        kmh = int(limit[0]) * (1.609 if "mph" in limit else 1)
    if tags.get("surface") in UNPAVED:
        kmh = min(kmh, 40)
    return metres / (kmh / 3.6)


def read(path):
    """Every drivable road as positions, timed links between them, and which positions are on a motorway."""
    places, links, motorway = {}, {}, set()
    for way in osmium.FileProcessor(path, osmium.osm.NODE | osmium.osm.WAY).with_locations():
        if not way.is_way() or way.tags.get("highway") not in SPEEDS:
            continue
        tags = way.tags
        if "no" in (tags.get("access"), tags.get("motor_vehicle")) or "private" in (tags.get("access"), tags.get("motor_vehicle")):
            continue
        oneway = tags.get("oneway")
        if tags.get("junction") == "roundabout" or (tags["highway"] == "motorway" and oneway is None):
            oneway = "yes"
        nodes = [(n.ref, flat((n.lon, n.lat))) for n in way.nodes if n.location.valid()]
        if tags["highway"].startswith("motorway"):
            motorway.update(n for n, _ in nodes)
        for (a, p), (b, q) in zip(nodes, nodes[1:]):
            places[a], places[b] = p, q
            cost = seconds(tags, math.dist(p, q))
            if oneway != "-1":
                links.setdefault(a, []).append((b, cost))
            if oneway not in {"yes", "1", "true"}:
                links.setdefault(b, []).append((a, cost))
    return places, links, motorway


def fastest(links, start, end, slower=frozenset()):
    """Nodes along the fastest way, or None. Links between `slower` nodes take longer."""
    best, came, queue, done = {start: 0.0}, {}, [(0.0, start)], set()
    while queue:
        cost, node = heapq.heappop(queue)
        if node == end:
            way = [end]
            while way[-1] != start:
                way.append(came[way[-1]])
            return way[::-1]
        if node in done:
            continue
        done.add(node)
        for other, more in links.get(node, ()):
            total = cost + more * (MARGIN if node in slower and other in slower else 1)
            if total < best.get(other, math.inf):
                best[other], came[other] = total, node
                heapq.heappush(queue, (total, other))
    return None


class Road:
    """One road, ready to try stops on."""

    def __init__(self, line, places, links, motorway, ids, tree):
        self.links, self.places = links, places
        points = [flat(p) for p in line]
        self.shape = shapely.LineString(points)
        near = {ids[i] for i in tree.query(self.shape.buffer(12), predicate="contains")} - motorway
        # Joined to another node along the road, so not just the first node of a side street.
        self.own = frozenset(n for n in near if any(m in near for m, _ in links.get(n, ())))
        own = sorted(self.own)
        self.nodes = [own[i] for i in shapely.STRtree(shapely.points([places[n] for n in own])).nearest(shapely.points(points))]
        # Roads are cut to length, so an end can lie a little beyond the last known position.
        ends = [self.shape.project(shapely.Point(places[self.nodes[i]])) for i in (0, -1)]
        self.shape = substring(self.shape, *ends)
        # A maps app could match a stop near a junction or overpass to the wrong road.
        self.clear = [
            not any(ids[i] in motorway or len({m for m, _ in links.get(ids[i], ())}) > 2 for i in tree.query(shapely.Point(p).buffer(40), predicate="contains"))
            for p in points
        ]
        self.legs = {}

    def leg(self, a, b, strict):
        key = (a, b, strict)
        if key not in self.legs:
            self.legs[key] = fastest(self.links, self.nodes[a], self.nodes[b], self.own if strict else frozenset())
        return self.legs[key]

    def measure(self, stops, strict):
        """Worst of both directions: (share of the road driven, distance compared with the road)."""
        share, extra = 1.0, 0.0
        for order in (stops, stops[::-1]):
            legs = [self.leg(a, b, strict) for a, b in zip(order, order[1:])]
            if None in legs:
                return 0.0, math.inf
            way = [self.places[n] for leg in legs for n in leg]
            if len(way) < 2:
                return 0.0, math.inf
            driven = shapely.LineString(way)
            share = min(share, self.shape.intersection(driven.buffer(25)).length / self.shape.length)
            extra = max(extra, driven.length / self.shape.length)
        return share, extra


def good(result):
    return result[0] >= 0.97 and result[1] <= 1.05


def choose(road, last):
    """Fewest stops that hold the route with room to spare, else the best there is."""
    clear = [i for i in range(1, last) if road.clear[i]] or list(range(1, last))
    inner = sorted({clear[round(k * (len(clear) - 1) / (CANDIDATES - 1))] for k in range(CANDIDATES)}) if clear else []
    # Near the middle first, so equally good choices are well spread.
    options = [[]] + [[i] for i in sorted(inner, key=lambda i: abs(i - last / 2))]
    options += [list(p) for p in sorted(combinations(inner, 2), key=lambda p: abs(p[0] - last / 3) + abs(p[1] - 2 * last / 3))]
    for strict in (True, False):
        for via in options:
            if good(road.measure([0, *via, last], strict)):
                return via, strict
    for n in range(3, 9):
        via = sorted({clear[round((k + 0.5) * len(clear) / n - 0.5)] for k in range(n)}) if clear else []
        if good(road.measure([0, *via, last], False)):
            return via, False
    return max(options, key=lambda via: (lambda r: r[0] - max(0, r[1] - 1))(road.measure([0, *via, last], False))), None


def work(line):
    road = Road(line, *shared)
    via, strict = choose(road, len(line) - 1)
    return via, strict, road.measure([0, *via, len(line) - 1], False)


def main(osm, target):
    global shared
    places, links, motorway = read(osm)
    ids = list(places)
    shared = (places, links, motorway, ids, shapely.STRtree(shapely.points([places[i] for i in ids])))
    with open(target) as f:
        data = json.load(f)
    with Pool() as pool:
        results = pool.map(work, [r["line"] for r in data["roads"]], chunksize=4)
    for road, (via, strict, (share, extra)) in zip(data["roads"], results):
        road["via"] = via
        if strict is None:
            print(f"Leaves the road: {road['id']} covers {share:.0%}, {extra:.2f} times the distance")
    counts = [len(via) for via, _, _ in results]
    print("Extra stops needed:", {n: counts.count(n) for n in sorted(set(counts))}, "without margin:", sum(s is False for _, s, _ in results))
    with open(target, "w") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))


shared = ()

if __name__ == "__main__":
    main(*sys.argv[1:])
