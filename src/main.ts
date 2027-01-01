import accountIcon from "lucide-static/icons/circle-user-round.svg?raw";
import backIcon from "lucide-static/icons/chevron-left.svg?raw";
import locateIcon from "lucide-static/icons/locate-fixed.svg?raw";
import navigationIcon from "lucide-static/icons/navigation.svg?raw";
import snowIcon from "lucide-static/icons/snowflake.svg?raw";
import starIcon from "lucide-static/icons/star.svg?raw";
import dataUrl from "../data/roads.json?url";
import { fill, h, icon, shape } from "./dom";
import { RoadMap } from "./map";
import { accountPanel, ratingSection } from "./panels";
import { drivers, Ratings } from "./ratings";
import { applePlansRoutes, between, formatMiles, googleHolds, isWinter, milesToRoad, nearby, NEARBY_MILES, roadMiles, routeLinks, shapePath, type Point, type Road } from "./roads";
import { Sheet } from "./sheet";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const header = $("header");
const body = $("body");
const locateButton = $<HTMLButtonElement>("locate");
const sheet = new Sheet($("sheet"), $("handle"), $<HTMLButtonElement>("grabber"));
const isApple = /iPhone|iPad|Macintosh/.test(navigator.userAgent);
const winter = isWinter(new Date());

let roads: Road[] = [];
let ratings = new Ratings([]);
let map: RoadMap | null = null;
let user: Point | null = null;
let locating = false;
/** Why the whole state is showing, when it isn't simply the starting point. */
let notice = "";
let listScroll = 0;
/** Shown once, on the first page after coming back from Google. */
let welcome = "";

const selectedRoad = () => roads.find((r) => r.id === decodeURIComponent(location.hash.slice(1)));
const ACCOUNT = "#account";
const selected = () => (location.hash === ACCOUNT && ratings.enabled ? "account" : selectedRoad());
const near = () => (user ? nearby(roads, user) : []);

function row(road: Road, miles: number | null) {
  const facts = [roadMiles(road), `${road.minutes} min`];
  if (miles !== null) facts.push(miles < 0.1 ? "You're here" : `${formatMiles(miles)} away`);
  if (road.flags.includes("toll")) facts.push("Toll");
  const rated = ratings.summary(road);
  return h("li", {},
    h("a", { class: "row", href: `#${road.id}`, id: `row-${road.id}` },
      shape(shapePath(road.line, 44, 5), 44),
      h("span", { class: "row-text" },
        h("span", { class: "row-name" }, road.name),
        h("span", { class: "row-place" }, [road.ref, between(road)].filter(Boolean).join(", ")),
        h("span", { class: "row-facts" }, facts.join(" · ")),
        rated ? h("span", { class: "row-rating" }, icon(starIcon), `${rated[0].toFixed(1)} from ${drivers(rated[1])}`) : null,
      ),
      h("span", { class: "row-score", "aria-label": `Score ${road.score}` }, String(road.score)),
    ),
  );
}

function winterNote(road?: Road) {
  if (!winter) return null;
  const text = road?.flags.includes("seasonal")
    ? "This road closes for part of the year. Check that it's open before you go"
    : "Check winter conditions before you go";
  return h("p", { class: "note" }, icon(snowIcon), text);
}

function showList() {
  const found = near();
  const local = found.length > 0;
  document.title = "Fun Roads";
  header.replaceChildren(
    h("div", { class: "title" },
      h("div", { class: "title-text" },
        h("h1", { tabindex: "-1" }, local ? "Fun roads near you" : "Fun roads in New Hampshire"),
        h("p", { class: "sub", role: "status" },
          locating ? "Finding your location" : local ? `${found.length} within ${NEARBY_MILES} miles, best first` : notice || `${roads.length} roads, best first`),
      ),
      ratings.enabled && h("a", { class: "round", href: ACCOUNT, "aria-label": "Account" }, icon(accountIcon)),
    ),
  );
  fill(
    body,
    welcome && h("p", { class: "status failed", role: "alert" }, takeWelcome()),
    !user && h("button", { class: "primary", type: "button", click: locate, ...(locating ? { disabled: "" } : {}) }, icon(locateIcon), "Show Roads Near Me"),
    winterNote(),
    h("ol", { class: "list" }, ...(local ? found.map((n) => row(n.road, n.miles)) : roads.map((r) => row(r, null)))),
  );
  body.scrollTop = listScroll;
  map?.select("");
  map?.emphasise(local ? found.map((n) => n.road.id) : null);
}

function takeWelcome() {
  const text = welcome;
  welcome = "";
  return text;
}

function fitList() {
  const found = near();
  if (found.length) map?.fitLines([...found.map((n) => n.road.line), [user!]], sheet.padding());
  else map?.fitState(sheet.padding());
}

function part(name: string, value: number, share: string) {
  return h("div", { class: "part" },
    h("dt", {}, name, " ", h("span", {}, share)),
    h("dd", {}, h("span", { class: "bar", "aria-hidden": "true" }, h("span", { style: `width:${value}%` })), h("span", { class: "part-value" }, String(value))),
  );
}

function scoreSection(road: Road) {
  const mapScore = ratings.mapScore(road);
  const change = road.score - mapScore;
  return h("section", { class: "scores", "aria-labelledby": "score-title" },
    h("h2", { id: "score-title" }, `Score ${road.score}`),
    change !== 0 && h("p", { class: "change" }, `${mapScore} from map data, ${change > 0 ? "plus" : "minus"} ${Math.abs(change)} from driver ratings`),
    h("dl", {}, part("Curves", road.curves, "50% of map score"), part("Scenery", road.scenery, "25%"), part("Quiet", road.quiet, "25%")),
    h("p", { class: "fine" }, "Scored from map data and compared with other New Hampshire roads. Quiet is an estimate, not a traffic count."),
  );
}

function showAccount() {
  document.title = "Account · Fun Roads";
  header.replaceChildren(
    h("div", { class: "title" },
      h("button", { class: "back", type: "button", "aria-label": "Back to list", click: goBack }, icon(backIcon)),
      h("div", { class: "title-text centered" }, h("h1", { tabindex: "-1" }, "Account")),
    ),
  );
  fill(body, accountPanel(ratings, () => map?.updateScores(), takeWelcome()));
  body.scrollTop = 0;
  if (sheet.detent === "low") sheet.to("half");
}

/** Buttons that load the whole road into the maps apps this device has. */
function mapActions(road: Road) {
  const links = routeLinks(road, user);
  const external = { target: "_blank", rel: "noopener" };
  const wholeInApple = applePlansRoutes(navigator.userAgent);
  const notes = ["Starts where you are, then follows the whole road."];
  if (isApple && !wholeInApple) notes.push("Your version of Apple Maps only goes to the start of it.");
  if (!googleHolds(road)) notes.push("Google Maps may leave it for a faster road part of the way.");
  return h("section", { class: "drive", "aria-label": "Directions" },
    h("div", { class: "actions" },
      isApple && h("a", { class: "primary", href: wholeInApple ? links.apple : links.appleStart, "aria-label": "Open in Apple Maps", ...external }, icon(navigationIcon), "Apple Maps"),
      h("a", { class: isApple ? "secondary" : "primary", href: links.google, "aria-label": "Open in Google Maps", ...external }, icon(navigationIcon), isApple ? "Google Maps" : "Open in Google Maps"),
    ),
    h("p", { class: "fine" }, notes.join(" ")),
  );
}

function showRoad(road: Road) {
  document.title = `${road.name} · Fun Roads`;
  const miles = user && milesToRoad(user, road.line);
  header.replaceChildren(
    h("div", { class: "title" },
      h("button", { class: "back", type: "button", "aria-label": "Back to list", click: goBack }, icon(backIcon)),
      h("div", { class: "title-text" },
        h("h1", { tabindex: "-1" }, road.name),
        h("p", { class: "sub" }, [road.ref, between(road)].filter(Boolean).join(", ")),
      ),
    ),
  );
  let score = scoreSection(road);
  const returned = welcome !== "";
  const facts: [string, string][] = [["Length", roadMiles(road)], ["Drive time", `${road.minutes} min`]];
  if (miles !== null) facts.push(["Away", miles < 0.1 ? "Here" : formatMiles(miles)]);
  if (road.flags.includes("toll")) facts.push(["Cost", "Toll"]);
  fill(
    body,
      h("dl", { class: "facts" }, ...facts.map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, v)))),
      mapActions(road),
      winterNote(road),
      score,
      ratings.enabled && ratingSection(ratings, road, () => {
        const updated = scoreSection(road);
        score.replaceWith(updated);
        score = updated;
        map?.updateScores();
      }, takeWelcome()),
  );
  body.scrollTop = 0;
  if (sheet.detent !== "half") sheet.to("half");
  if (returned) body.querySelector(".rating")?.scrollIntoView({ block: "nearest" });
  map?.select(road.id);
  map?.fitLines([road.line], sheet.padding());
}

/** True when the list is one step back in this tab's history. */
let cameFromList = false;

function goBack() {
  if (cameFromList) history.back();
  else {
    history.replaceState(null, "", location.pathname + location.search);
    route();
  }
}

let current: Road | "account" | undefined;

function route() {
  const next = selected();
  const previous = current;
  current = next;
  if (next) {
    if (!previous) listScroll = body.scrollTop;
    if (next === "account") showAccount();
    else showRoad(next);
    header.querySelector("h1")?.focus({ preventScroll: true });
  } else {
    cameFromList = false;
    showList();
    if (previous === "account") header.querySelector<HTMLElement>(".round")?.focus({ preventScroll: true });
    else if (previous) {
      fitList();
      document.getElementById(`row-${previous.id}`)?.focus({ preventScroll: true });
    }
  }
}

function open(id: string) {
  if (typeof current === "object" && current.id === id) return;
  if (current) {
    history.replaceState(null, "", `#${id}`);
    route();
  } else location.hash = id;
}

function locate() {
  if (locating) return;
  if (!("geolocation" in navigator)) return located("Location isn't available in this browser, so here's the whole state");
  locating = true;
  locateButton.classList.add("busy");
  if (!current) showList();
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      user = [coords.longitude, coords.latitude];
      map?.showUser(user);
      located(near().length ? "" : `No fun roads within ${NEARBY_MILES} miles of you, so here's the whole state`);
    },
    (error) =>
      located(
        error.code === error.PERMISSION_DENIED
          ? "Location is off, so here's the whole state. You can allow it in your browser settings"
          : "Couldn't find your location, so here's the whole state",
      ),
    { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 },
  );
}

function located(message: string) {
  locating = false;
  notice = message;
  listScroll = 0;
  locateButton.classList.remove("busy");
  // Asking for nearby roads from a road's page returns to the list.
  if (current) return goBack();
  showList();
  fitList();
}

function showLoading() {
  header.replaceChildren(h("h1", {}, "Fun roads in New Hampshire"), h("p", { class: "sub", role: "status" }, "Loading roads"));
  body.replaceChildren(h("div", { class: "skeleton", "aria-hidden": "true" }, ...Array.from({ length: 5 }, () => h("div", {}))));
}

/** Pick up where the driver left off before going to Google. */
async function finishSignIn(cancelled: boolean) {
  const pending = Ratings.takePending();
  if (!pending) return;
  history.replaceState(null, "", `/${pending.hash}`);
  if (cancelled || !ratings.email) {
    welcome = "Sign-in didn't finish. You can try again";
    return;
  }
  const road = roads.find((r) => r.id === pending.road);
  if (!road || !pending.stars) return;
  welcome = await ratings.rate(road, pending.stars).then(
    () => "Your rating is saved",
    () => "You're signed in, but your rating didn't save. Tap a star to try again",
  );
}

const wait = (ms: number) => new Promise<"late">((done) => setTimeout(() => done("late"), ms));

/** Get ratings before the first list if they come quickly, so roads don't jump around while being read. */
async function loadRatings() {
  ratings = new Ratings(roads);
  const url = new URL(location.href);
  const cancelled = url.searchParams.has("error");
  if (cancelled) history.replaceState(null, "", url.pathname + url.hash);
  const returning = Ratings.hasPending();
  const loaded = ratings.load();
  if (returning) {
    await Promise.race([loaded, wait(15000)]);
    await finishSignIn(cancelled);
    return;
  }
  if ((await Promise.race([loaded, wait(1500)])) !== "late") return;
  void loaded.then(() => {
    map?.updateScores();
    // Refresh quietly, but never under a driver's finger.
    if (!current && !locating && body.scrollTop === 0) showList();
    else if (typeof current === "object" && !body.contains(document.activeElement) && body.scrollTop === 0) showRoad(current);
  });
}

async function start() {
  showLoading();
  try {
    const response = await fetch(dataUrl);
    if (!response.ok) throw new Error(String(response.status));
    roads = (await response.json()).roads;
  } catch {
    header.replaceChildren(h("h1", {}, "Roads didn't load"), h("p", { class: "sub", role: "alert" }, "Check your connection and try again"));
    body.replaceChildren(h("button", { class: "primary", type: "button", click: start }, "Try Again"));
    return;
  }
  await loadRatings();
  try {
    map = new RoadMap($("map"), roads, sheet.padding(), open);
  } catch {
    // No WebGL: the list and road pages still work without a map.
    $("map").replaceChildren(h("p", { class: "map-error" }, "The map can't be shown in this browser"));
  }
  route();
  // Only locate without asking if permission was already given.
  const permission = await navigator.permissions?.query({ name: "geolocation" }).catch(() => null);
  if (permission?.state === "granted" && !current) locate();
}

locateButton.append(icon(locateIcon));
locateButton.addEventListener("click", locate);
addEventListener("hashchange", () => {
  // Going straight from one page to another means the list is no longer one step back.
  if (selected()) cameFromList = !current;
  route();
});
void start();

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  // Installing or offline use is a bonus, so a failure here is fine to ignore.
  addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
