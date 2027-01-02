import { svg, svgPath } from "./dom";
import { keyframes, lengthOf, pose, thereAndBack, type Spot } from "./drive";
import { BOUNCE, byStrength, motion, TRAVEL } from "./motion";
import { shapeSpots, spotsPath, type Point } from "./roads";

/** Draw a line from its start to its end. */
export function drawLine(path: SVGPathElement, length: number, duration: number, delay = 0) {
  return path.animate(
    { strokeDasharray: [`${length + 1}`, `${length + 1}`], strokeDashoffset: [length + 1, 0] },
    { duration, delay, easing: TRAVEL, fill: "backwards" },
  );
}

/** A small car from above, facing right. */
function car() {
  const part = (className: string, x: number, y: number, width: number, height: number, rx: number) =>
    svg("rect", { class: className, x, y, width, height, rx });
  return svg("g", {},
    part("car-body", -9, -4.75, 18, 9.5, 3.2),
    part("car-glass", 1.2, -3.3, 2.8, 6.6, 1.1),
    part("car-glass", -6.2, -3, 1.9, 6, 0.9),
    part("car-light", 7.2, -3.7, 1.2, 2, 0.6),
    part("car-light", 7.2, 1.7, 1.2, 2, 0.6),
  );
}

export interface Picture {
  el: SVGSVGElement;
  /** Let the car drive, or hold it where it is while nobody can see it. */
  moving: (on: boolean) => void;
}

let masks = 0;

/** A road drawn large that paints itself, then has a car drive it. */
export function roadPicture(line: Point[], width: number, height: number): Picture {
  const spots: Spot[] = shapeSpots(line, width, 20, height);
  const d = spotsPath(spots);
  const [road, centre] = [svgPath(d), svgPath(d)];
  const poses = thereAndBack(spots);
  const shape = car();
  const driver = svg("g", { class: "car" }, shape);
  driver.style.transform = pose(poses[0]);
  const el = svg("svg", { viewBox: `0 0 ${width} ${height}`, class: "painted", "aria-hidden": "true" }, road, centre, driver);
  if (motion() === "off") return { el, moving: () => {} };

  const length = lengthOf(spots);
  const draw = byStrength(1500, 750);
  // The painted line follows the road by uncovering it, because its dashes can't be drawn as one line.
  const cover = svgPath(d);
  const id = `paint-${++masks}`;
  const mask = svg("mask", { id, maskUnits: "userSpaceOnUse", x: 0, y: 0, width, height }, cover);
  el.prepend(mask);
  centre.setAttribute("mask", `url(#${id})`);
  drawLine(road, length, draw);
  drawLine(cover, length, draw, draw * 0.3).onfinish = () => {
    centre.removeAttribute("mask");
    mask.remove();
  };

  const ready = draw * 1.15;
  shape.animate({ transform: ["scale(0)", "scale(1)"] }, { duration: byStrength(520, 300), delay: ready, easing: byStrength(BOUNCE, TRAVEL), fill: "backwards" });
  const speed = byStrength(75, 48);
  const driving = driver.animate(keyframes(poses), { duration: (poses[poses.length - 1].at / speed) * 1000, delay: ready + 500, iterations: Infinity });
  return { el, moving: (on) => (on ? driving.play() : driving.pause()) };
}
