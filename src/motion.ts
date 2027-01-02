import { keep, recall } from "./keep";

export const MOTIONS = ["playful", "smooth", "off"] as const;
export type Motion = (typeof MOTIONS)[number];

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let choice: Motion | undefined;

/** The driver's choice, or what their phone asks for until they make one. */
export const motion = (): Motion => choice ?? (reduced.matches ? "off" : "playful");

/** The value for the current strength. Off never gets this far. */
export const byStrength = <T>(playful: T, smooth: T): T => (motion() === "playful" ? playful : smooth);

const show = () => (document.documentElement.dataset.motion = motion());

export function startMotion() {
  choice = MOTIONS.find((m) => m === recall("motion"));
  show();
  reduced.addEventListener("change", show);
}

export function setMotion(next: Motion) {
  choice = next;
  keep("motion", next);
  show();
}

export const TRAVEL = "cubic-bezier(0.45, 0, 0.1, 1)";
/** Goes a little too far, then settles. */
export const BOUNCE = "cubic-bezier(0.34, 1.45, 0.5, 1)";

/** Starts gently and lands softly, like TRAVEL, for things drawn a frame at a time. */
export const eased = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

/** Run once, when something is first on screen. */
export function whenSeen(el: Element, run: () => void) {
  const watcher = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    watcher.disconnect();
    run();
  }, { threshold: 0.6 });
  watcher.observe(el);
}

/** Count a number up or down to its new value. */
export function count(el: HTMLElement, from: number, to: number) {
  const time = byStrength(1300, 700);
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - start) / time));
    el.textContent = String(Math.round(from + (to - from) * (1 - (1 - t) ** 3)));
    if (t < 1 && el.isConnected) requestAnimationFrame(step);
    else if (motion() === "playful") el.animate({ transform: ["scale(1)", "scale(1.18)", "scale(1)"] }, { duration: 360, easing: "ease-out" });
  };
  step(start);
}
