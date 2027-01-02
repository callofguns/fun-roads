import accountIcon from "lucide-static/icons/circle-user-round.svg?raw";
import bookmarkIcon from "lucide-static/icons/bookmark.svg?raw";
import backIcon from "lucide-static/icons/chevron-left.svg?raw";
import nextIcon from "lucide-static/icons/chevron-right.svg?raw";
import homeIcon from "lucide-static/icons/house.svg?raw";
import locateIcon from "lucide-static/icons/locate-fixed.svg?raw";
import mapIcon from "lucide-static/icons/map.svg?raw";
import navigationIcon from "lucide-static/icons/navigation.svg?raw";
import dataUrl from "../data/roads.json?url";
import { fill, h, icon } from "./dom";
import { homeMoving, showHome, showWelcome } from "./home";
import { keep, recall, recent, saved } from "./keep";
import { RoadMap } from "./map";
import { count, motion, startMotion, whenSeen } from "./motion";
import { accountPanel, ratingSection } from "./panels";
import { Ratings } from "./ratings";
import { applePlansRoutes, formatMiles, googleHolds, isWinter, milesToRoad, nearby, NEARBY_MILES, openNow, roadMiles, routeLinks, surprise, type Point, type Road } from "./roads";
import { note, place, row } from "./row";
import { settingsPanel } from "./settings";
import { Sheet } from "./sheet";
import { EDGE, followSwipes, type Track } from "./swipe";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const home = $("home");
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
let signInResult = "";

/** What's on screen: one of the two tabs, settings, the account page, or a road. */
type View = "home" | "map" | "settings" | "account" | Road;
const isTab = (v: View | undefined) => v === "home" || v === "map";

function requested(): View {
  const hash = decodeURIComponent(location.hash.slice(1));
  if (hash === "map" || hash === "settings" || (hash === "account" && ratings.enabled)) return hash;
  return roads.find((r) => r.id === hash) ?? "home";
}

const near = () => (user ? nearby(roads, user) : []);
const milesTo = (road: Road) => user && milesToRoad(user, road.line);

function winterNote(road?: Road) {
  if (!winter) return null;
  const text = road?.flags.includes("seasonal")
    ? "This road closes for part of the year. Check that it's open before you go"
    : "Check winter conditions before you go";
  return note(text);
}

/** What a page puts in the panel. */
interface Page {
  header: HTMLElement;
  body: (Node | string | null | false)[];
}

function listPage(): Page {
  const found = near();
  const local = found.length > 0;
  return {
    header: h("div", { class: "title" },
      h("div", { class: "title-text" },
        h("h1", { tabindex: "-1" }, local ? "Fun roads near you" : "Fun roads in New Hampshire"),
        h("p", { class: "sub", role: "status" },
          locating ? "Finding your location" : local ? `${found.length} within ${NEARBY_MILES} miles, best first` : notice || `${roads.length} roads, best first`),
      ),
      ratings.enabled && h("a", { class: "round", href: "#account", "aria-label": "Account" }, icon(accountIcon)),
    ),
    body: [
      !user && h("button", { class: "primary", type: "button", click: locate, ...(locating ? { disabled: "" } : {}) }, icon(locateIcon), "Show Roads Near Me"),
      winterNote(),
      h("ol", { class: "list" }, ...(local ? found.map((n) => row(n.road, n.miles, ratings.summary(n.road))) : roads.map((r) => row(r, null, ratings.summary(r))))),
    ],
  };
}

function showList() {
  const found = near();
  const page = listPage();
  document.title = "Map · Fun Roads";
  fill(header, page.header);
  fill(body, signInResult && h("p", { class: "status failed", role: "alert" }, takeSignInResult()), ...page.body);
  body.scrollTop = listScroll;
  map?.select("");
  map?.emphasise(found.length ? found.map((n) => n.road.id) : null);
}

function takeSignInResult() {
  const text = signInResult;
  signInResult = "";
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
    h("dd", {}, h("span", { class: "bar", "aria-hidden": "true" }, h("span", { style: `--v:${value / 100}` })), h("span", { class: "part-value" }, String(value))),
  );
}

/** `from` counts the score up or down to its new value. `filling` also fills the bars. */
function scoreSection(road: Road, from = road.score, filling = false) {
  const mapScore = ratings.mapScore(road);
  const change = road.score - mapScore;
  const moving = motion() !== "off";
  const number = h("span", { class: "score-number" }, String(moving ? from : road.score));
  const section = h("section", { class: "scores", "aria-labelledby": "score-title" },
    h("h2", { id: "score-title", "aria-label": `Score ${road.score}` }, "Score ", number),
    change !== 0 && h("p", { class: "change" }, `${mapScore} from map data, ${change > 0 ? "plus" : "minus"} ${Math.abs(change)} from driver ratings`),
    h("dl", {}, part("Curves", road.curves, "50% of map score"), part("Scenery", road.scenery, "25%"), part("Quiet", road.quiet, "25%")),
    h("p", { class: "fine" }, "Scored from map data and compared with other New Hampshire roads. Quiet is an estimate, not a traffic count."),
  );
  if (moving && from !== road.score) whenSeen(number, () => count(number, from, road.score));
  if (moving && filling) {
    for (const part of section.querySelectorAll(".part")) {
      part.classList.add("waiting");
      whenSeen(part, () => part.classList.remove("waiting"));
    }
  }
  return section;
}

/** A page that isn't a road: a back button and a title. */
function plainPage(title: string, content: HTMLElement) {
  document.title = `${title} · Fun Roads`;
  header.replaceChildren(
    h("div", { class: "title" },
      h("button", { class: "back", type: "button", "aria-label": "Back", click: goBack }, icon(backIcon)),
      h("div", { class: "title-text centered" }, h("h1", { tabindex: "-1" }, title)),
    ),
  );
  fill(body, content);
  body.scrollTop = 0;
  if (sheet.detent === "low") sheet.to("half");
}

const showAccount = () => plainPage("Account", accountPanel(ratings, () => map?.updateScores(), takeSignInResult()));

function showSettings() {
  const pool = near().map((n) => n.road);
  plainPage("Settings", settingsPanel(openNow(pool.length ? pool : roads, winter)[0]));
  sheet.to("full");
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

function saveButton(road: Road) {
  const button = h("button", { class: "round save", type: "button", "aria-label": "Save road", click: () => {
    if (saved.has(road.id)) saved.remove(road.id);
    else saved.add(road.id);
    draw();
  } }, icon(bookmarkIcon));
  const draw = () => button.setAttribute("aria-pressed", String(saved.has(road.id)));
  draw();
  return button;
}

/** The roads a driver flips through: the same ones, in the same order, as the list. */
function siblings(road: Road): Road[] {
  const found = near().map((n) => n.road);
  return found.includes(road) ? found : roads;
}

/** Keeps the panel at its height while flipping between roads. */
let flipping = false;
/** The page slid in with its score already showing. */
let slid = false;

function flipTo(road: Road, bySwipe = false) {
  flipping = true;
  slid = bySwipe;
  replace(`#${road.id}`);
  flipping = slid = false;
}

/** The same as swiping, for anyone who can't or doesn't. */
function pager(road: Road) {
  const all = siblings(road);
  const at = all.indexOf(road);
  const step = (to: Road | undefined, label: string, ...content: HTMLElement[]) =>
    h("button", { class: "round", type: "button", "aria-label": label, click: () => to && flipTo(to), ...(to ? {} : { disabled: "" }) }, ...content);
  return h("nav", { class: "pager", "aria-label": "More roads" },
    step(all[at - 1], "Previous road", icon(backIcon)),
    h("span", {}, `${at + 1} of ${all.length}${all === roads ? "" : " near you"}`),
    step(all[at + 1], "Next road", icon(nextIcon)),
  );
}

function roadPage(road: Road, message = "", arriving = false): Page {
  const miles = milesTo(road);
  let score = scoreSection(road, arriving ? 0 : road.score, arriving);
  let shown = road.score;
  const facts: [string, string][] = [["Length", roadMiles(road)], ["Drive time", `${road.minutes} min`]];
  if (miles !== null) facts.push(["Away", miles < 0.1 ? "Here" : formatMiles(miles)]);
  if (road.flags.includes("toll")) facts.push(["Cost", "Toll"]);
  return {
    header: h("div", { class: "title" },
      h("button", { class: "back", type: "button", "aria-label": "Back", click: goBack }, icon(backIcon)),
      h("div", { class: "title-text" },
        h("h1", { tabindex: "-1" }, road.name),
        h("p", { class: "sub" }, place(road)),
      ),
      saveButton(road),
    ),
    body: [
      h("dl", { class: "facts" }, ...facts.map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, v)))),
      mapActions(road),
      winterNote(road),
      score,
      ratings.enabled && ratingSection(ratings, road, () => {
        const updated = scoreSection(road, shown);
        shown = road.score;
        score.replaceWith(updated);
        score = updated;
        map?.updateScores();
      }, message),
      pager(road),
    ],
  };
}

let lastShown: Road | undefined;

function showRoad(road: Road) {
  const result = takeSignInResult();
  const page = roadPage(road, result, road !== lastShown && !slid);
  lastShown = road;
  document.title = `${road.name} · Fun Roads`;
  fill(header, page.header);
  fill(body, ...page.body);
  body.scrollTop = 0;
  if (sheet.detent !== "half" && !flipping) sheet.to("half");
  if (result) body.querySelector(".rating")?.scrollIntoView({ block: "nearest" });
  map?.select(road.id);
  map?.fitLines([road.line], sheet.padding());
}

let welcomed = recall("welcomed") === true;

function drawHome() {
  document.title = "Fun Roads";
  if (!welcomed) {
    document.body.dataset.view = "welcome";
    return showWelcome(home, roads, winter, (share) => {
      welcomed = true;
      keep("welcomed", true);
      document.body.dataset.view = "home";
      drawHome();
      if (share) locate();
      home.scrollTop = 0;
      home.querySelector("h1")?.focus({ preventScroll: true });
    });
  }
  showHome(home, { roads, near: near(), user, locating, notice, winter, ratings, milesTo, locate, surprise: openSurprise });
}

const surprised = new Set<string>();

function openSurprise() {
  const found = near().map((n) => n.road);
  const road = surprise(openNow(found.length ? found : roads, winter), surprised);
  surprised.add(road.id);
  location.hash = road.id;
}

/** Started the first time it's needed, so the Home Screen opens without loading a map. */
function ensureMap() {
  if (mapTried) return;
  mapTried = true;
  try {
    map = new RoadMap($("map"), roads, sheet.padding(), open);
    if (user) map.showUser(user);
  } catch {
    // No WebGL: the list and road pages still work without a map.
    $("map").replaceChildren(h("p", { class: "map-error" }, "The map can't be shown in this browser"));
  }
}
let mapTried = false;

let current: View | undefined;
/** The tab that is one step back in this tab's history, if any. */
let cameFrom: View | undefined;
/** The map is already showing the list's roads, perhaps moved by the driver, so leave it alone. */
let mapOnList = false;

/** Change the address without adding a step to go back to. */
function replace(hash: string) {
  history.replaceState(null, "", location.pathname + location.search + hash);
  route();
}

function goBack() {
  if (cameFrom) history.back();
  else replace("#map");
}

let peek: HTMLElement | null = null;

/** Put a page beside the panel's current one, ready to slide in. */
function slidePanel(page: Page | null, from: "left" | "right", scrollTop: number, done: () => void): Track {
  const width = $("sheet").offsetWidth;
  const side = from === "left" ? -width : width;
  if (page) {
    const inside = h("div", { class: "body" });
    fill(inside, ...page.body);
    peek = h("div", { class: "peek", "aria-hidden": "true", inert: "" }, h("div", { class: "peek-header" }, page.header), inside);
    $("sheet").append(peek);
    inside.scrollTop = scrollTop;
  }
  return {
    width,
    stuck: !page,
    place: (dx) => {
      for (const el of [header, body]) el.style.transform = `translateX(${dx}px)`;
      if (!peek) return;
      peek.style.transform = `translateX(${side + dx}px)`;
      // The bars fill as the page is pulled in.
      if (motion() !== "off") peek.style.setProperty("--arrive", String(Math.abs(dx) / width));
    },
    done,
    cancelled: clearSlide,
  };
}

/** Slide Home over the map, in or out. */
function slideHome(out: boolean, done: () => void): Track {
  const { title } = document;
  if (out) showList();
  else drawHome();
  document.body.dataset.sliding = "home";
  homeMoving(true);
  const width = innerWidth;
  return {
    width,
    place: (dx) => (home.style.transform = `translateX(${out ? dx : dx - width}px)`),
    done,
    cancelled: () => {
      // Drawing the other tab changed these.
      document.title = title;
      document.body.dataset.view = out ? "home" : "map";
      homeMoving(out);
      clearSlide();
    },
  };
}

function clearSlide() {
  peek?.remove();
  peek = null;
  for (const el of [home, header, body]) el.style.transform = "";
  delete document.body.dataset.sliding;
}

/** Open a tab as if it was tapped, but straight away. */
function enterTab(tab: "home" | "map") {
  history.pushState(null, "", tab === "home" ? location.pathname + location.search : "#map");
  route();
}

function beginSwipe(from: Element, x: number, direction: "left" | "right"): Track | null {
  if (current === "home") {
    if (direction === "right" || document.body.dataset.view === "welcome") return null;
    // The map itself starts after the swipe, so it can't make the swipe stutter.
    return slideHome(true, () => enterTab("map"));
  }
  if (x < EDGE && direction === "right") {
    if (current === "map" || cameFrom === "home") {
      return slideHome(false, () => {
        if (current === "map") return enterTab("home");
        document.body.dataset.view = "home";
        clearSlide();
        goBack();
      });
    }
    return slidePanel(listPage(), "left", listScroll, goBack);
  }
  if (typeof current !== "object" || !$("sheet").contains(from)) return null;
  const all = siblings(current);
  const to = all[all.indexOf(current) + (direction === "left" ? 1 : -1)];
  return slidePanel(to ? roadPage(to) : null, direction === "left" ? "right" : "left", 0, () => flipTo(to, true));
}

const VIEWED_AFTER = 2500;
let viewing: ReturnType<typeof setTimeout> | undefined;

/** Roads only flipped past don't count as viewed. */
function noteViewed(road: Road) {
  clearTimeout(viewing);
  if (flipping) viewing = setTimeout(() => recent.add(road.id), VIEWED_AFTER);
  else recent.add(road.id);
}

function route() {
  clearSlide();
  clearTimeout(viewing);
  const next = requested();
  const previous = current;
  if (previous === "map") listScroll = body.scrollTop;
  current = next;
  const tab = next === "home" ? "home" : "map";
  document.body.dataset.view = tab;
  // Settings opens from Home, so it stays lit there.
  const lit = next === "settings" ? "home" : tab;
  for (const t of ["home", "map"]) {
    if (t === lit) $(`tab-${t}`).setAttribute("aria-current", "page");
    else $(`tab-${t}`).removeAttribute("aria-current");
  }
  if (typeof next !== "object") lastShown = undefined;
  if (previous === "settings" && next !== "settings") sheet.to("half");
  homeMoving(next === "home");
  if (next === "home") {
    drawHome();
    if (previous === "settings") home.querySelector<HTMLElement>('a[href="#settings"]')?.focus({ preventScroll: true });
    if (typeof previous === "object") focusRoad(home, previous);
    return;
  }
  ensureMap();
  if (next === "map") {
    showList();
    if (!mapOnList) fitList();
    mapOnList = true;
    if (previous === "account") header.querySelector<HTMLElement>(".round")?.focus({ preventScroll: true });
    else if (typeof previous === "object") focusRoad(body, previous);
    return;
  }
  if (next === "account") showAccount();
  else if (next === "settings") showSettings();
  else {
    mapOnList = false;
    noteViewed(next);
    showRoad(next);
  }
  header.querySelector("h1")?.focus({ preventScroll: true });
}

function focusRoad(within: HTMLElement, road: Road) {
  within.querySelector<HTMLElement>(`a[href="#${CSS.escape(road.id)}"]`)?.focus({ preventScroll: true });
}

/** A road was tapped on the map. */
function open(id: string) {
  if (typeof current === "object" && current.id === id) return;
  if (isTab(current)) location.hash = id;
  else replace(`#${id}`);
}

/** Where the driver was when location was asked for. */
let askedFrom: View | undefined;

function locate() {
  if (locating) return;
  if (!("geolocation" in navigator)) return located("Location isn't available in this browser, so here's the whole state");
  locating = true;
  askedFrom = current;
  locateButton.classList.add("busy");
  refreshTab();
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
  mapOnList = false;
  if (!isTab(current)) {
    // Asking for nearby roads from a road's page goes to the list. Otherwise they opened this page while waiting, so stay.
    if (askedFrom === current) cameFrom === "map" ? history.back() : replace("#map");
    return;
  }
  refreshTab();
  if (current === "map") {
    fitList();
    mapOnList = true;
  }
}

function refreshTab() {
  if (current === "home") drawHome();
  else if (current === "map") showList();
}

/** Before roads are ready, both tabs show the same thing. */
function showStatus(title: string, text: string, role: string, content: () => HTMLElement) {
  document.body.dataset.view = location.hash.length > 1 ? "map" : "home";
  const heading = () => [h("h1", {}, title), h("p", { class: "sub", role }, text)];
  fill(home, h("header", {}, ...heading()), content());
  fill(header, ...heading());
  fill(body, content());
}

const showLoading = () =>
  showStatus("Fun Roads", "Loading roads", "status", () => h("div", { class: "skeleton", "aria-hidden": "true" }, ...Array.from({ length: 5 }, () => h("div", {}))));

/** Pick up where the driver left off before going to Google. */
async function finishSignIn(cancelled: boolean) {
  const pending = Ratings.takePending();
  if (!pending) return;
  history.replaceState(null, "", `/${pending.hash}`);
  if (cancelled || !ratings.email) {
    signInResult = "Sign-in didn't finish. You can try again";
    return;
  }
  const road = roads.find((r) => r.id === pending.road);
  if (!road || !pending.stars) return;
  signInResult = await ratings.rate(road, pending.stars).then(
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
    if (isTab(current) && !locating && (current === "home" ? home : body).scrollTop === 0) refreshTab();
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
    showStatus("Roads didn't load", "Check your connection and try again", "alert", () => h("button", { class: "primary", type: "button", click: start }, "Try Again"));
    return;
  }
  await loadRatings();
  route();
  // Only locate without asking if permission was already given.
  const permission = await navigator.permissions?.query({ name: "geolocation" }).catch(() => null);
  if (permission?.state === "granted" && isTab(current)) locate();
}

startMotion();
locateButton.append(icon(locateIcon));
locateButton.addEventListener("click", locate);
for (const [id, svg] of [["home", homeIcon], ["map", mapIcon]]) {
  const tab = $(`tab-${id}`);
  tab.prepend(icon(svg));
  tab.addEventListener("click", (e) => {
    if (current !== id) return;
    // Tapping the tab you're on scrolls it to the top.
    e.preventDefault();
    (id === "home" ? home : body).scrollTo({ top: 0, behavior: motion() === "off" ? "auto" : "smooth" });
  });
}
followSwipes(beginSwipe);
// A pull from the edge goes back, so keep the map from moving with it.
addEventListener("touchstart", (e) => {
  if (e.touches[0].clientX < EDGE && $("map").contains(e.target as Node)) e.stopPropagation();
}, { capture: true, passive: true });
addEventListener("hashchange", () => {
  if (!current) return;
  // Going straight from one road to another means a tab is no longer one step back.
  if (!isTab(requested())) cameFrom = isTab(current) ? current : undefined;
  route();
});
void start();

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  // Installing or offline use is a bonus, so a failure here is fine to ignore.
  addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
