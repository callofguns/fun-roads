export type Spot = [x: number, y: number];

/** Where a car is, which way it faces in degrees, and when it gets there. */
export interface Pose {
  x: number;
  y: number;
  angle: number;
  at: number;
}

/** Half the distance between the axles. */
const AXLE = 5;
const STEP = 3;
/** Turning round takes as long as driving this far. */
const TURN_ROUND = 45;

export function lengthOf(line: Spot[]): number {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
  return total;
}

function spotAt(line: Spot[], distance: number): Spot {
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const size = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (distance <= size && size > 0) return [a[0] + ((b[0] - a[0]) * distance) / size, a[1] + ((b[1] - a[1]) * distance) / size];
    distance -= size;
  }
  return line[line.length - 1];
}

/**
 * Drive along a line once, slowing for bends and at both ends.
 * `at` counts up in distance, so dividing by a speed gives seconds.
 */
export function driveAlong(line: Spot[]): Pose[] {
  const length = lengthOf(line);
  const reach = Math.min(AXLE, length / 4);
  const steps = Math.max(2, Math.ceil((length - reach * 2) / STEP));
  const poses: Pose[] = [];
  for (let i = 0; i <= steps; i++) {
    const middle = reach + ((length - reach * 2) * i) / steps;
    // Both axles stay on the road, so the car swings through bends instead of snapping round them.
    const [back, front] = [spotAt(line, middle - reach), spotAt(line, middle + reach)];
    let angle = (Math.atan2(front[1] - back[1], front[0] - back[0]) * 180) / Math.PI;
    const last = poses[i - 1]?.angle ?? angle;
    // Keep turning the short way, never a full spin.
    angle += Math.round((last - angle) / 360) * 360;
    poses.push({ x: (front[0] + back[0]) / 2, y: (front[1] + back[1]) / 2, angle, at: 0 });
  }
  const stride = (length - reach * 2) / steps;
  for (let i = 1; i < poses.length; i++) {
    const [before, after] = [poses[Math.max(0, i - 3)], poses[Math.min(steps, i + 3)]];
    const bend = Math.min(2, Math.abs(after.angle - before.angle) / 60);
    const fromEnd = Math.min(i, poses.length - i) * stride;
    poses[i].at = poses[i - 1].at + stride * (1 + bend * 0.8 + Math.max(0, 1 - fromEnd / 24) * 2);
  }
  return poses;
}

/** There, turn round, back, and turn round again, so it can repeat without a jump. */
export function thereAndBack(line: Spot[]): Pose[] {
  const there = driveAlong(line);
  const end = there[there.length - 1];
  const back = there.map((p) => ({ ...p, angle: p.angle + 180, at: end.at + TURN_ROUND + (end.at - p.at) })).reverse();
  const home = back[back.length - 1];
  return [...there, ...back, { ...home, angle: home.angle + 180, at: home.at + TURN_ROUND }];
}

export const pose = ({ x, y, angle }: Pose) => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${angle.toFixed(1)}deg)`;

export function keyframes(poses: Pose[]): Keyframe[] {
  const total = poses[poses.length - 1].at;
  return poses.map((p) => ({ transform: pose(p), offset: p.at / total }));
}
