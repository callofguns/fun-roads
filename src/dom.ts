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
export function icon(source: string): HTMLElement {
  const el = h("span", { class: "icon", "aria-hidden": "true" });
  el.innerHTML = source;
  return el;
}

/** Build part of a drawing. */
export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, ...children: SVGElement[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  el.append(...children);
  return el;
}

export const svgPath = (d: string, className = "") => svg("path", className ? { d, class: className } : { d });

export const shape = (path: string, size: number) => svg("svg", { viewBox: `0 0 ${size} ${size}`, class: "shape", "aria-hidden": "true" }, svgPath(path));
