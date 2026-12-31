"""Pure scoring maths. Everything here works on points spaced STEP metres apart."""
import math

import numpy as np

STEP = 25.0
WEIGHTS = {"curves": 0.50, "scenery": 0.25, "quiet": 0.25}
TIGHT_R, STRAIGHT_R = 60.0, 400.0  # metres: full credit below, none above
CORNER_DEG = 55.0  # a single sharper vertex is a turn at a junction, not a bend

CLASS_QUIET = {"unclassified": 1.0, "tertiary": 0.9, "secondary": 0.7, "primary": 0.5, "trunk": 0.25}
CLASS_MPH = {"unclassified": 30, "tertiary": 35, "secondary": 40, "primary": 45, "trunk": 50}


def resample(xy, step=STEP):
    """Evenly spaced points along a polyline, and their distances along it."""
    xy = np.asarray(xy, float)
    seg = np.hypot(*np.diff(xy, axis=0).T)
    keep = np.r_[True, seg > 0]
    xy = xy[keep]
    dist = np.r_[0, np.cumsum(seg[seg > 0])]
    at = np.arange(0, dist[-1] + 1e-9, step)
    return np.c_[np.interp(at, dist, xy[:, 0]), np.interp(at, dist, xy[:, 1])], at


def smooth(values, sigma_m):
    """Gaussian average along the road; ends are padded with the edge value."""
    values = np.asarray(values, float)
    r = max(1, int(3 * sigma_m / STEP))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) * STEP / sigma_m) ** 2)
    return np.convolve(np.pad(values, r, mode="edge"), k / k.sum(), mode="valid")


def radii(pts):
    """Bend radius in metres at each point (inf when straight)."""
    if len(pts) < 5:
        return np.full(len(pts), np.inf)
    p = np.c_[smooth(pts[:, 0], 25), smooth(pts[:, 1], 25)]
    d = np.diff(p, axis=0)
    turn = np.diff(np.unwrap(np.arctan2(d[:, 1], d[:, 0])))
    seg = np.hypot(d[:, 0], d[:, 1])
    curvature = np.abs(turn) / np.maximum((seg[:-1] + seg[1:]) / 2, 1e-6)
    curvature = np.r_[0, curvature, 0]
    # Padding distorts the ends, so they get no curve credit.
    curvature[:3] = curvature[-3:] = 0
    with np.errstate(divide="ignore"):
        return np.where(curvature > 1e-9, 1 / np.maximum(curvature, 1e-9), np.inf)


def curve_credit(r):
    r = np.clip(r, TIGHT_R, STRAIGHT_R)
    return np.log(STRAIGHT_R / r) / math.log(STRAIGHT_R / TIGHT_R)


def corner_distances(xy):
    """Distances along the raw line of junction-style corners."""
    xy = np.asarray(xy, float)
    d = np.diff(xy, axis=0)
    seg = np.hypot(d[:, 0], d[:, 1])
    ang = np.arctan2(d[:, 1], d[:, 0])
    turn = np.abs((np.diff(ang) + math.pi) % (2 * math.pi) - math.pi)
    # Both legs must be long, otherwise it is a well-drawn hairpin.
    sharp = (turn > math.radians(CORNER_DEG)) & (np.minimum(seg[:-1], seg[1:]) > 20)
    return np.cumsum(seg)[:-1][sharp]


def quiet_credit(road_class, urban, junctions_per_km, near_stop):
    base = np.array([CLASS_QUIET[c] for c in road_class])
    q = base * (1 - 0.6 * np.asarray(urban, float)) * np.exp(-np.asarray(junctions_per_km) / 12)
    return np.where(near_stop, q * 0.3, q)


def scenery_credit(water, protected, wood, viewpoint, peaks):
    """Booleans per point, except peaks: number of peaks nearby."""
    return np.minimum(
        1.0,
        0.45 * water + 0.25 * protected + 0.10 * wood + 0.30 * viewpoint + 0.08 * np.minimum(peaks, 4),
    )


def best_stretches(value, threshold, min_len):
    """Non-overlapping [start, end) runs that beat the threshold, best first within each split."""
    out, todo = [], [(0, len(value))]
    while todo:
        lo, hi = todo.pop()
        if hi - lo < min_len:
            continue
        total = np.r_[0, np.cumsum(value[lo:hi] - threshold)]
        gain = total - np.minimum.accumulate(total)
        end = int(np.argmax(gain))
        if gain[end] <= 0:
            continue
        start = int(np.argmin(total[: end + 1]))
        if end - start >= min_len:
            out.append((lo + start, lo + end))
        todo += [(lo, lo + start), (lo + end, hi)]
    return sorted(out)


def drive_seconds(mph, r):
    """Legal-speed estimate, slowing for bends at a gentle 0.25 g."""
    v = np.minimum(np.asarray(mph) * 0.44704, np.sqrt(0.25 * 9.81 * np.minimum(r, 1e5)))
    return float(np.sum(STEP / np.maximum(v, 4)))


def overall(scores):
    return sum(WEIGHTS[k] * scores[k] for k in WEIGHTS)
