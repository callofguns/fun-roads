import navigationIcon from "lucide-static/icons/navigation.svg?raw";
import { drawLine } from "./alive";
import { h, icon, shape, svg, svgPath } from "./dom";
import { driveAlong, keyframes, lengthOf, type Spot } from "./drive";
import { byStrength, count, motion } from "./motion";
import { roadMiles, shapePath, spotsPath, type Point, type Road } from "./roads";
import { place } from "./row";

/** The demo is drawn at this size, whatever the phone. */
const WIDTH = 320;
const HEIGHT = 280;
/** How much of it the map keeps above the panel. */
const MAP = 116;

const flat = ([lng, lat]: Point): Spot => [lng * Math.cos((44.2 * Math.PI) / 180), -lat];

/** Scale and move some lines to fill a box. */
function fitTo(lines: Spot[][], [left, top, right, bottom]: [number, number, number, number]) {
  const xs = lines.flat().map((p) => p[0]);
  const ys = lines.flat().map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min((right - left) / (maxX - minX), (bottom - top) / (maxY - minY));
  const x = (left + right) / 2 - ((minX + maxX) / 2) * scale;
  const y = (top + bottom) / 2 - ((minY + maxY) / 2) * scale;
  return { scale, x, y, apply: (line: Spot[]): Spot[] => line.map((p) => [p[0] * scale + x, p[1] * scale + y]) };
}

/**
 * A small working picture of the app for the welcome: a road is picked, its score
 * appears, and the whole drive opens in a maps app. Each time round picks the next road.
 */
export function demo(picks: Road[], roads: Road[]): HTMLElement {
  const lines = picks.map((r) => r.line.map(flat));
  // A little right of the middle, because there are no roads to show across the Maine border.
  const overview = fitTo(lines, [72, 18, WIDTH - 8, MAP - 18]);
  const near = (line: Spot[]) => overview.apply(line).some(([x, y]) => x > -60 && x < WIDTH + 60 && y > -60 && y < MAP + 60);
  const around = roads.map((r) => r.line.map(flat)).filter(near).map(overview.apply);
  const world = svg("g", { class: "demo-world" }, ...around.map((line) => svgPath(spotsPath(line))));
  const chosen = svg("g", { class: "demo-chosen" });
  const map = svg("svg", { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, class: "demo-map" }, world, chosen);

  const rows = picks.map((road) =>
    h("div", { class: "demo-row" },
      shape(shapePath(road.line, 32, 3), 32),
      h("span", {}, h("b", {}, road.name), h("small", {}, `${roadMiles(road)} · ${road.minutes} min`)),
      h("strong", {}, String(road.score)),
    ));
  const name = h("b", {});
  const where = h("small", {});
  const score = h("strong", {});
  const bars = ["Curves", "Scenery", "Quiet"].map(() => h("span", {}));
  const open = h("div", { class: "demo-open" }, icon(navigationIcon), "Open in Maps");
  const list = h("div", { class: "demo-page demo-list" }, ...rows);
  const page = h("div", { class: "demo-page demo-road" },
    h("div", { class: "demo-title" }, h("span", {}, name, where), h("span", { class: "demo-score" }, h("small", {}, "Score"), score)),
    h("div", { class: "demo-bars" }, ...bars.map((bar, i) => h("span", {}, h("small", {}, ["Curves", "Scenery", "Quiet"][i]), h("span", { class: "bar" }, bar)))),
    open,
  );
  const street = h("b", {});
  const arrive = h("small", {});
  const routeMap = svg("svg", { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, class: "demo-map" });
  const maps = h("div", { class: "demo-maps" }, routeMap, h("div", { class: "demo-banner" }, icon(navigationIcon), h("span", {}, street, arrive)));
  const finger = h("div", { class: "demo-finger" });
  const screen = h("div", { class: "demo-screen", "aria-hidden": "true" }, map, h("div", { class: "demo-sheet" }, list, page), maps, finger);
  const el = h("figure", { class: "demo", role: "img", "aria-label": "How it works: pick a road, see its score, then open the whole drive in your maps app" }, screen);

  const show = (state: "list" | "road" | "maps") => (screen.dataset.show = state);
  const camera = (to: { scale: number; x: number; y: number }) => {
    const scale = to.scale / overview.scale;
    world.style.transform = `translate(${to.x - overview.x * scale}px, ${to.y - overview.y * scale}px) scale(${scale})`;
  };

  /** Everything the road's own page needs, before it is shown. */
  const prepare = (i: number) => {
    const road = picks[i];
    name.textContent = street.textContent = road.name;
    where.textContent = place(road);
    arrive.textContent = `${roadMiles(road)} · ${road.minutes} min`;
    score.textContent = String(road.score);
    bars.forEach((bar, n) => bar.style.setProperty("--v", String([road.curves, road.scenery, road.quiet][n] / 100)));
    const close = fitTo([lines[i]], [60, 20, WIDTH - 60, MAP - 20]);
    const line = close.apply(lines[i]);
    chosen.replaceChildren(svgPath(spotsPath(line), "casing"), svgPath(spotsPath(line)));

    const whole = fitTo([lines[i]], [70, 96, WIDTH - 70, HEIGHT - 34]);
    const route = whole.apply(lines[i]);
    const others = roads.filter((r) => r !== road).map((r) => whole.apply(r.line.map(flat))).filter((l) => l.some(([x, y]) => x > 0 && x < WIDTH && y > 0 && y < HEIGHT));
    const puck = svg("g", {}, svg("circle", { r: 9, class: "puck" }));
    puck.style.transform = `translate(${route[0][0]}px, ${route[0][1]}px)`;
    routeMap.replaceChildren(...others.map((l) => svgPath(spotsPath(l), "street")), svgPath(spotsPath(route), "casing"), svgPath(spotsPath(route), "route"), puck);
    return { close, line, route, puck };
  };

  if (motion() === "off") {
    camera(prepare(0).close);
    show("road");
    return el;
  }

  const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const tap = async (target: HTMLElement, across: number) => {
    // Measured inside the demo, so it lands right at any size.
    const [box, all] = [target.getBoundingClientRect(), screen.getBoundingClientRect()];
    finger.style.translate = `${box.left - all.left + box.width * across}px ${box.top - all.top + box.height / 2}px`;
    finger.classList.add("here");
    await sleep(520);
    finger.classList.add("down");
    target.classList.add("pressed");
    await sleep(190);
    finger.classList.remove("down", "here");
    setTimeout(() => target.classList.remove("pressed"), 160);
  };

  const play = async () => {
    await sleep(900);
    for (let i = 0; el.isConnected; i = (i + 1) % picks.length) {
      await tap(rows[i], 0.72);
      const { close, line, route, puck } = prepare(i);
      score.textContent = "0";
      page.classList.add("waiting");
      const [draw, slow] = [byStrength(1300, 800), byStrength(1, 0.8)];
      for (const path of chosen.querySelectorAll("path")) drawLine(path, lengthOf(line), draw, 350);
      camera(close);
      show("road");
      await sleep(450);
      page.classList.remove("waiting");
      count(score, 0, picks[i].score);
      await sleep(2500 * slow);
      if (!el.isConnected) return;
      await tap(open, 0.82);
      show("maps");
      await sleep(600);
      const drive = puck.animate(keyframes(driveAlong(route)), { duration: 3000, easing: "ease-in-out", fill: "forwards" });
      await sleep(900);
      // The maps app covers everything now, so the app can go back to its list unseen.
      camera(overview);
      chosen.replaceChildren();
      screen.classList.add("behind");
      await drive.finished;
      await sleep(900);
      screen.classList.remove("behind");
      show("list");
      await sleep(1300);
    }
  };
  show("list");
  void play();
  return el;
}
