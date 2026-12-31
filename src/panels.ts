import starIcon from "lucide-static/icons/star.svg?raw";
import googleIcon from "./google.svg?raw";
import { fill, h, icon } from "./dom";
import { drivers, SignedOutError, type Ratings } from "./ratings";
import type { Road } from "./roads";

const FAILED = "That didn't save. Check your connection and try again";

function googleButton(ratings: Ratings, then: Parameters<Ratings["signIn"]>[0], fail: (message: string) => void) {
  const button = h("button", {
    class: "google", type: "button",
    click: () => {
      button.disabled = true;
      ratings.signIn(then).catch(() => {
        button.disabled = false;
        fail("Google sign-in didn't open. Check your connection and try again");
      });
    },
  }, icon(googleIcon), "Sign in with Google");
  return button;
}

/** Average rating plus this driver's own stars. */
export function ratingSection(ratings: Ratings, road: Road, onChange: () => void, firstMessage = ""): HTMLElement {
  const section = h("section", { class: "rating", "aria-labelledby": "rating-title" });
  let message = firstMessage;
  let failed = false;
  let busy = false;
  /** Stars tapped before signing in. */
  let waiting = 0;

  const draw = () => {
    const mine = ratings.mine[road.id] ?? 0;
    const lit = waiting || mine;
    const summary = ratings.summary(road);
    const focused = section.contains(document.activeElement) ? document.activeElement?.getAttribute("data-key") : null;
    fill(
      section,
      h("h2", { id: "rating-title" }, "Driver rating"),
      h("p", { class: "average" }, summary ? h("b", {}, summary[0].toFixed(1)) : "No ratings yet", summary ? ` out of 5 from ${drivers(summary[1])}` : ""),
      h("div", { class: "stars", role: "group", "aria-label": "Your rating" },
        ...[1, 2, 3, 4, 5].map((n) =>
          h("button", {
            type: "button", class: n <= lit ? "star lit" : "star", "data-key": `star-${n}`,
            "aria-label": `${n} ${n === 1 ? "star" : "stars"}`, "aria-pressed": String(n === lit), click: () => pick(n),
          }, icon(starIcon)),
        ),
      ),
      waiting > 0 && h("div", { class: "sign-in" },
        h("p", {}, `Sign in to save your ${waiting} ${waiting === 1 ? "star" : "stars"}. Your name and email stay private`),
        googleButton(ratings, { hash: `#${road.id}`, road: road.id, stars: waiting }, (m) => say(m, true)),
      ),
      h("p", { class: failed ? "status failed" : "status", role: "status" }, message || (!waiting && !mine ? "Tap a star if you've driven it" : "")),
      mine > 0 && !waiting && h("button", { class: "plain", type: "button", "data-key": "remove", click: () => void send(null) }, "Remove My Rating"),
    );
    if (focused) (section.querySelector<HTMLElement>(`[data-key="${focused}"]`) ?? section.querySelector<HTMLElement>(".star"))?.focus({ preventScroll: true });
  };
  const say = (text: string, isFailure = false) => {
    message = text;
    failed = isFailure;
    draw();
  };
  const pick = (stars: number) => {
    if (busy) return;
    if (ratings.email) return void send(stars);
    waiting = stars;
    say("");
    section.scrollIntoView({ block: "nearest" });
  };
  const send = async (stars: number | null) => {
    if (busy) return;
    busy = true;
    const before = ratings.mine[road.id];
    // Show the choice at once, and put it back if saving fails.
    if (stars) ratings.mine[road.id] = stars;
    say("Saving");
    try {
      await ratings.rate(road, stars);
      say(stars ? "Your rating is saved" : "Your rating is removed");
      onChange();
    } catch (error) {
      if (error instanceof SignedOutError) {
        waiting = stars ?? 0;
        say("You've been signed out");
      } else {
        if (before) ratings.mine[road.id] = before;
        else delete ratings.mine[road.id];
        say(FAILED, true);
      }
    } finally {
      busy = false;
    }
  };
  draw();
  return section;
}

/** The account page: sign in, sign out, or delete everything. */
export function accountPanel(ratings: Ratings, onChange: () => void, firstMessage = ""): HTMLElement {
  const panel = h("div", { class: "account" });
  const draw = (message = firstMessage, confirming = false) => {
    const count = Object.keys(ratings.mine).length;
    const run = (action: () => Promise<void>, done: string) => async () => {
      for (const b of panel.querySelectorAll("button")) b.disabled = true;
      try {
        await action();
        onChange();
        draw(done);
      } catch {
        draw("That didn't work. Check your connection and try again");
      }
    };
    fill(
      panel,
      message && h("p", { class: "status", role: "status" }, message),
      ...(ratings.email
        ? [
            h("dl", { class: "facts" },
              h("div", {}, h("dt", {}, "Signed in as"), h("dd", { class: "email" }, ratings.email)),
              h("div", {}, h("dt", {}, "Roads rated"), h("dd", {}, String(count))),
            ),
            h("button", { class: "secondary", type: "button", click: run(() => ratings.signOut(), "You're signed out") }, "Sign Out"),
            confirming
              ? h("div", { class: "confirm" },
                  h("p", {}, "This removes your account and all your ratings. It can't be undone"),
                  h("button", { class: "danger", type: "button", click: run(() => ratings.deleteAccount(), "Your account and ratings are deleted") }, "Delete Everything"),
                  h("button", { class: "plain", type: "button", click: () => draw("") }, "Keep My Account"),
                )
              : h("button", { class: "plain red", type: "button", click: () => {
                  draw("", true);
                  panel.querySelector<HTMLElement>(".confirm .plain")?.focus();
                } }, "Delete Account"),
          ]
        : [h("p", { class: "lead" }, "Sign in to rate roads you've driven. Everything else works without an account"), googleButton(ratings, { hash: "#account" }, (m) => draw(m))]),
      h("p", { class: "fine" }, "Other people only see average ratings, never who gave them. ", h("a", { href: "/privacy.html" }, "Privacy")),
    );
  };
  draw();
  return panel;
}
