"""Sanity checks on the generated file."""
import json
import math
from pathlib import Path

ROADS = json.loads((Path(__file__).parents[2] / "data/roads.json").read_text())["roads"]


def km(line):
    return sum(math.hypot((a[0] - b[0]) * 81, (a[1] - b[1]) * 111.2) for a, b in zip(line, line[1:]))


def test_ids_are_unique():
    assert len({r["id"] for r in ROADS}) == len(ROADS)


def test_scores_match_the_agreed_mix_and_are_ranked():
    for r in ROADS:
        assert all(0 <= r[k] <= 100 for k in ("score", "curves", "scenery", "quiet"))
        assert abs(r["score"] - (r["curves"] * 0.5 + r["scenery"] * 0.25 + r["quiet"] * 0.25)) <= 1.1
    assert [r["score"] for r in ROADS] == sorted((r["score"] for r in ROADS), reverse=True)


def test_lines_match_their_length_and_stay_in_new_hampshire():
    for r in ROADS:
        assert abs(km(r["line"]) - r["km"]) < 0.05 * r["km"] + 0.1, r["id"]
        assert all(-72.6 < x < -70.6 and 42.69 < y < 45.32 for x, y in r["line"]), r["id"]


def test_drive_times_are_plausible():
    for r in ROADS:
        assert 10 < r["km"] / 1.609 / (max(r["minutes"], 1) / 60) < 70, r["id"]


def test_map_stops_are_in_order_along_the_road():
    for r in ROADS:
        assert r["via"] == sorted(set(r["via"])) and all(0 < i < len(r["line"]) - 1 for i in r["via"]), r["id"]
