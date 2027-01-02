import accountIcon from "lucide-static/icons/circle-user-round.svg?raw";
import locateIcon from "lucide-static/icons/locate-fixed.svg?raw";
import settingsIcon from "lucide-static/icons/settings.svg?raw";
import shuffleIcon from "lucide-static/icons/shuffle.svg?raw";
import { roadPicture, type Picture } from "./alive";
import { demo } from "./demo";
import { fill, h, icon } from "./dom";
import { recent, saved } from "./keep";
import { motion } from "./motion";
import type { Ratings } from "./ratings";
import { NEARBY_MILES, nearby, openNow, type Nearby, type Point, type Road } from "./roads";
import { facts, note, place, ratingLine, row } from "./row";

export interface HomeState {
  roads: Road[];
  near: Nearby[];
  user: Point | null;
  locating: boolean;
  notice: string;
  winter: boolean;
  ratings: Ratings;
  milesTo: (road: Road) => number | null;
  locate: () => void;
  surprise: () => void;
}

let picture: (Picture & { key: string }) | undefined;

/** The same picture until the road changes, so redrawing Home doesn't start it over. */
function pictureOf(road: Road) {
  const key = `${road.id} ${motion()}`;
  if (picture?.key !== key) picture = { key, ...roadPicture(road.line, 340, 200) };
  return picture.el;
}

/** Hold the car while Home is out of sight. */
export const homeMoving = (on: boolean) => picture?.moving(on);

export function showHome(el: HTMLElement, state: HomeState) {
  const { roads, near, user, locating, notice, winter, ratings, milesTo } = state;
  const local = near.length > 0;
  const pool = local ? near.map((n) => n.road) : roads;
  const best = openNow(pool, winter)[0];
  const find = (ids: readonly string[]) => ids.map((id) => roads.find((r) => r.id === id)).filter((r) => r !== undefined);
  const list = (items: Road[]) => h("ol", { class: "list" }, ...items.map((r) => row(r, milesTo(r), ratings.summary(r))));
  const savedRoads = find(saved.all);
  const recentRoads = find(recent.all.filter((id) => !saved.has(id)));
  const redraw = () => showHome(el, state);

  fill(el,
    h("header", { class: "title" },
      h("div", { class: "title-text" },
        h("h1", { tabindex: "-1" }, "Fun Roads"),
        h("p", { class: "sub", role: "status" },
          locating ? "Finding your location" : local ? `${near.length} ${near.length === 1 ? "road" : "roads"} within ${NEARBY_MILES} miles` : notice || `${roads.length} roads in New Hampshire`),
      ),
      ratings.enabled && h("a", { class: "round", href: "#account", "aria-label": "Account" }, icon(accountIcon)),
      h("a", { class: "round", href: "#settings", "aria-label": "Settings" }, icon(settingsIcon)),
    ),
    h("div", { class: "home-columns" },
      h("section", { "aria-labelledby": "best-title" },
        h("h2", { id: "best-title" }, local ? "Best road near you" : "Best road in New Hampshire"),
        h("a", { class: "best", href: `#${best.id}` },
          pictureOf(best),
          h("span", { class: "best-text" },
            h("span", { class: "row-text" },
              h("span", { class: "best-name" }, best.name),
              h("span", { class: "row-place" }, place(best)),
              h("span", { class: "row-facts" }, facts(best, milesTo(best))),
              ratingLine(ratings.summary(best)),
            ),
            h("span", { class: "best-score" }, h("span", {}, "Score"), " ", String(best.score)),
          ),
        ),
        h("div", { class: "actions" },
          !user && h("button", { class: "primary", type: "button", click: state.locate, ...(locating ? { disabled: "" } : {}) }, icon(locateIcon), "Near Me"),
          h("button", { class: user ? "primary" : "secondary", type: "button", id: "surprise", click: state.surprise }, icon(shuffleIcon), "Surprise Me"),
        ),
        winter && note("Roads known to close for winter are left out. Check conditions before you go"),
      ),
      h("div", {},
        h("section", { "aria-labelledby": "saved-title" },
          h("h2", { id: "saved-title" }, "Saved"),
          savedRoads.length ? list(savedRoads) : h("p", { class: "empty" }, "Tap the bookmark on any road to keep it here"),
        ),
        recentRoads.length > 0 && h("section", { "aria-labelledby": "recent-title" },
          h("div", { class: "heading" },
            h("h2", { id: "recent-title" }, "Recently viewed"),
            h("button", { class: "plain", type: "button", "aria-label": "Clear recently viewed", click: () => {
              recent.clear();
              redraw();
              el.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
            } }, "Clear"),
          ),
          list(recentRoads),
        ),
      ),
    ),
  );
}

/** Shown once, before the first Home Screen. */
export function showWelcome(el: HTMLElement, roads: Road[], winter: boolean, done: (locate: boolean) => void) {
  const star = roads.find((r) => r.name === "Mount Washington Auto Road") ?? roads[0];
  const picks = openNow(nearby(roads, star.line[0]).map((n) => n.road), winter).slice(0, 3);
  fill(el,
    h("div", { class: "welcome" },
      demo(picks, roads),
      h("h1", { tabindex: "-1" }, "Find a fun road to drive"),
      h("p", { class: "lead" }, `${roads.length} paved New Hampshire roads, scored for curves, scenery and quiet. Pick one and open the whole drive in your maps app.`),
      h("p", { class: "lead" }, "Share your location to see what's close. It stays on your phone."),
      h("div", { class: "welcome-actions" },
        h("button", { class: "primary", type: "button", click: () => done(true) }, icon(locateIcon), "Show Roads Near Me"),
        h("button", { class: "plain", type: "button", click: () => done(false) }, "Browse Without Location"),
      ),
    ),
  );
}
