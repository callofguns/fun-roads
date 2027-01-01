/** Something a sideways swipe moves. */
export interface Track {
  /** How far a full swipe travels, in pixels. */
  width: number;
  /** Nothing lies this way, so it only gives a little and springs back. */
  stuck?: boolean;
  /** Put things where the finger is. 0 is the resting position. */
  place: (dx: number) => void;
  /** The swipe went through and everything has arrived. */
  done: () => void;
  /** Everything is back where it started. */
  cancelled: () => void;
}

export type Direction = "left" | "right";

/** Swipes that start this close to the left edge mean "go back", wherever they are. */
export const EDGE = 40;
const SETTLE = 300;
const still = matchMedia("(prefers-reduced-motion: reduce)");

/** Whether a swipe that is let go here should go through. `speed` is pixels per millisecond. */
export function goesThrough(dx: number, speed: number, width: number, direction: Direction): boolean {
  const sign = direction === "left" ? -1 : 1;
  const [far, fast] = [dx * sign, speed * sign];
  if (far <= 0 || fast < -0.2) return false;
  return far > width * 0.35 || (fast > 0.4 && far > 24);
}

/**
 * Follow sideways swipes by finger or pen. `begin` says what a swipe moves, or null to leave it alone.
 * Elements that should react need `touch-action: pan-y` or `none`, or the browser keeps the gesture.
 */
export function followSwipes(begin: (from: Element, x: number, direction: Direction) => Track | null) {
  const { classList } = document.body;
  /** From the first sideways movement until everything has settled. */
  let busy = false;

  addEventListener("pointerdown", (e) => {
    if (busy || !e.isPrimary || e.pointerType === "mouse" || !(e.target instanceof Element)) return;
    const from = e.target;
    let track: Track | null = null;
    let direction: Direction = "left";
    let lastX = e.clientX;
    let lastTime = e.timeStamp;
    let speed = 0;

    const stop = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", end);
      removeEventListener("pointercancel", end);
      removeEventListener("pointerdown", second);
    };
    const offset = (x: number) => {
      // Only the side it started towards has something to show.
      const dx = direction === "left" ? Math.min(0, x - e.clientX) : Math.max(0, x - e.clientX);
      return track!.stuck ? dx * 0.2 : Math.max(-track!.width, Math.min(track!.width, dx));
    };
    const move = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      const dx = m.clientX - e.clientX;
      const dy = m.clientY - e.clientY;
      if (!track) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 10) return;
        direction = dx < 0 ? "left" : "right";
        if (Math.abs(dx) > Math.abs(dy) * 1.2 && !document.querySelector(".dragging")) track = begin(from, e.clientX, direction);
        if (!track) return stop();
        busy = true;
        classList.add("swiping");
      }
      speed = (m.clientX - lastX) / Math.max(1, m.timeStamp - lastTime);
      lastX = m.clientX;
      lastTime = m.timeStamp;
      track.place(offset(m.clientX));
    };
    const end = (u: PointerEvent) => {
      if (u.pointerId !== e.pointerId) return;
      stop();
      if (!track) return;
      const going = track;
      // A finger that rested before letting go isn't flicking.
      if (u.timeStamp - lastTime > 80) speed = 0;
      const through = u.type === "pointerup" && !going.stuck && goesThrough(u.clientX - e.clientX, speed, going.width, direction);
      classList.add("settling");
      going.place(through ? going.width * (direction === "left" ? -1 : 1) : 0);
      setTimeout(() => {
        classList.remove("swiping", "settling");
        busy = false;
        if (through) going.done();
        else going.cancelled();
      }, still.matches ? 0 : SETTLE);
    };
    // A second finger means zooming, not swiping.
    const second = (o: PointerEvent) => {
      if (!track && o.pointerId !== e.pointerId) stop();
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
    addEventListener("pointerdown", second);
  });

  // A swipe that began on a link or button must not also press it.
  const block = (c: Event) => {
    if (busy) c.stopPropagation(), c.preventDefault();
  };
  addEventListener("click", block, { capture: true });
}
