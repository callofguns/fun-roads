export type Detent = "low" | "half" | "full";
const ORDER: Detent[] = ["low", "half", "full"];
const WIDE = matchMedia("(min-width: 900px)");

/** A bottom sheet with three resting heights. On wide screens it is a fixed side panel. */
export class Sheet {
  detent: Detent = "half";
  private shift = 0;

  constructor(
    private el: HTMLElement,
    private handle: HTMLElement,
    private grabber: HTMLButtonElement,
  ) {
    let startY = 0;
    let startShift = 0;
    let lastY = 0;
    let lastTime = 0;
    let speed = 0;
    let dragging = false;

    handle.addEventListener("pointerdown", (e) => {
      if (WIDE.matches || (e.pointerType === "mouse" && e.button !== 0)) return;
      startY = lastY = e.clientY;
      startShift = this.shift;
      lastTime = e.timeStamp;
      speed = 0;
      dragging = false;
      const move = (m: PointerEvent) => {
        if (m.pointerId !== e.pointerId) return;
        // A few pixels of slack keep taps on header buttons working.
        if (!dragging && (Math.abs(m.clientY - startY) < 6 || document.body.classList.contains("swiping"))) return;
        // Mostly sideways is a swipe between pages.
        if (!dragging && Math.abs(m.clientX - e.clientX) > Math.abs(m.clientY - startY)) return;
        if (!dragging) {
          dragging = true;
          handle.setPointerCapture(e.pointerId);
          el.classList.add("dragging");
        }
        speed = (m.clientY - lastY) / Math.max(1, m.timeStamp - lastTime);
        lastY = m.clientY;
        lastTime = m.timeStamp;
        this.place(Math.min(this.shiftFor("low"), Math.max(0, startShift + m.clientY - startY)));
      };
      const up = (u: PointerEvent) => {
        if (u.pointerId !== e.pointerId) return;
        removeEventListener("pointermove", move);
        removeEventListener("pointerup", up);
        removeEventListener("pointercancel", up);
        if (!dragging) return;
        el.classList.remove("dragging");
        const target = this.shift + speed * 180;
        const near = (d: Detent) => Math.abs(this.shiftFor(d) - target);
        this.to(ORDER.reduce((a, b) => (near(b) < near(a) ? b : a)));
        // Swallow the click that follows a drag.
        const stop = (c: Event) => (c.stopPropagation(), c.preventDefault());
        handle.addEventListener("click", stop, { capture: true, once: true });
        setTimeout(() => handle.removeEventListener("click", stop, { capture: true }), 0);
      };
      addEventListener("pointermove", move);
      addEventListener("pointerup", up);
      addEventListener("pointercancel", up);
    });
    grabber.addEventListener("click", () => this.to(this.detent === "full" ? "low" : ORDER[ORDER.indexOf(this.detent) + 1]));
    addEventListener("resize", () => this.to(this.detent));
    this.to("half");
  }

  private shiftFor(detent: Detent): number {
    const height = this.el.offsetHeight;
    if (detent === "full") return 0;
    const visible = detent === "half" ? Math.max(340, innerHeight * 0.56 - this.below()) : this.handle.offsetHeight + 12;
    return Math.max(0, height - visible);
  }

  /** Height of the tab bar under the sheet. */
  private below(): number {
    return parseFloat(getComputedStyle(this.el).bottom) || 0;
  }

  private place(shift: number) {
    this.shift = shift;
    this.el.style.setProperty("--shift", `${shift}px`);
    document.documentElement.style.setProperty("--sheet-visible", `${this.el.offsetHeight - shift + this.below()}px`);
  }

  to(detent: Detent) {
    this.detent = detent;
    this.place(WIDE.matches ? 0 : this.shiftFor(detent));
    this.grabber.setAttribute("aria-expanded", String(detent === "full"));
    this.grabber.setAttribute("aria-label", detent === "full" ? "Collapse panel" : "Expand panel");
  }

  /** Space the map must keep clear so its content stays visible. */
  padding() {
    if (WIDE.matches) return { top: 88, right: 48, bottom: 48, left: this.el.offsetWidth + 64 };
    // At full height the map is hidden anyway, so plan for the half position.
    const visible = this.el.offsetHeight - this.shiftFor(this.detent === "full" ? "half" : this.detent);
    return { top: 56, right: 80, bottom: Math.min(visible, innerHeight - this.below() - 200) + 24, left: 32 };
  }
}
