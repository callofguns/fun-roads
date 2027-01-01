import { shapePath, type Point } from "./roads";

type Child = Node | string | null | false | undefined;

/** Build an element. Text always goes in as text, never as HTML, because road names come from public data. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | ((e: Event) => void)> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (typeof value === "function") el.addEventListener(key, value);
    else el.setAttribute(key, value);
  }
  fill(el, ...children);
  return el;
}

/** Replace an element's contents, skipping empty entries. */
export function fill(el: Element, ...children: Child[]) {
  el.replaceChildren(...children.filter((c): c is Node | string => c !== null && c !== false && c !== undefined && c !== ""));
}

/** One of our bundled icons. */
export function icon(svg: string): HTMLElement {
  const el = h("span", { class: "icon", "aria-hidden": "true" });
  el.innerHTML = svg;
  return el;
}

const SVG = "http://www.w3.org/2000/svg";

function drawing(width: number, height: number, className: string, ...paths: string[]): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("class", className);
  svg.setAttribute("aria-hidden", "true");
  for (const d of paths) {
    const line = document.createElementNS(SVG, "path");
    line.setAttribute("d", d);
    svg.append(line);
  }
  return svg;
}

export const shape = (path: string, size: number) => drawing(size, size, "shape", path);

/** A road drawn large, with a painted centre line. */
export function paintedRoad(line: Point[], width: number, height: number): SVGSVGElement {
  const path = shapePath(line, width, 20, height);
  return drawing(width, height, "painted", path, path);
}
