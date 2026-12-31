import math
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).parents[1]))
import scoring as s


def arc(radius, degrees=180, every=20):
    a = np.arange(0, math.radians(degrees), every / radius)
    return np.c_[radius * np.cos(a), radius * np.sin(a)]


@pytest.mark.parametrize("radius", [80, 150, 300])
def test_radius_is_recovered(radius):
    pts, _ = s.resample(arc(radius))
    middle = s.radii(pts)[4:-4]
    assert np.median(middle) == pytest.approx(radius, rel=0.15)


def test_straight_road_gets_no_curve_credit():
    pts, _ = s.resample([(0, 0), (3000, 0)])
    assert s.curve_credit(s.radii(pts)).max() == 0


def test_tighter_bends_score_higher():
    c = s.curve_credit(np.array([50, 100, 200, 500]))
    assert list(c) == sorted(c, reverse=True) and c[0] == 1 and c[-1] == 0


def test_junction_turn_is_a_corner_but_a_drawn_hairpin_is_not():
    assert len(s.corner_distances([(0, 0), (200, 0), (200, 200)])) == 1
    assert len(s.corner_distances(arc(25, every=8))) == 0


def test_quiet_drops_for_busy_urban_and_stops():
    q = s.quiet_credit(["tertiary", "primary", "tertiary", "tertiary"], [0, 0, 1, 0], [0] * 4, [False, False, False, True])
    assert q[0] == max(q) and all(q[1:] < q[0])


def test_scenery_is_capped():
    t = np.array([True])
    assert s.scenery_credit(t, t, t, t, np.array([9]))[0] == 1


def test_best_stretch_trims_dull_ends():
    v = np.r_[np.zeros(50), np.ones(100), np.zeros(50)]
    assert s.best_stretches(v, 0.5, 20) == [(50, 150)]


def test_two_separate_good_stretches():
    v = np.r_[np.ones(40), np.zeros(100), np.ones(40)]
    assert s.best_stretches(v, 0.5, 20) == [(0, 40), (140, 180)]


def test_short_stretch_is_dropped():
    assert s.best_stretches(np.r_[np.zeros(50), np.ones(5)], 0.5, 20) == []


def test_weights_are_the_agreed_mix():
    assert s.WEIGHTS == {"curves": 0.5, "scenery": 0.25, "quiet": 0.25}
    assert s.overall({"curves": 100, "scenery": 0, "quiet": 0}) == 50


def test_drive_time_on_a_straight():
    assert s.drive_seconds([45] * 40, np.full(40, np.inf)) == pytest.approx(1000 / (45 * 0.44704))
