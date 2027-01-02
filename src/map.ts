import type { FeatureCollection } from "geojson";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { byStrength, eased, motion } from "./motion";
import type { Point, Road } from "./roads";

maplibregl.setWorkerUrl(workerUrl);

const NEW_HAMPSHIRE: [Point, Point] = [[-72.56, 42.69], [-70.6, 45.31]];
const STYLES = "https://tiles.openfreemap.org/styles/";
const COLORS = {
  light: { road: "#00704a", casing: "#ffffff" },
  dark: { road: "#4cc38a", casing: "#10151a" },
};

export interface Padding {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export class RoadMap {
  private map: maplibregl.Map;
  private dark = matchMedia("(prefers-color-scheme: dark)");
  /** The frame that draws the chosen road, and whether it still has to start. */
  private drawing = 0;
  private undrawn = false;
  private marker: maplibregl.Marker | null = null;
  private shown: string[] | null = null;
  private selected = "";

  constructor(
    container: HTMLElement,
    private roads: Road[],
    padding: Padding,
    private onPick: (id: string) => void,
  ) {
    this.map = new maplibregl.Map({
      container,
      style: this.style(),
      bounds: NEW_HAMPSHIRE,
      fitBoundsOptions: { padding },
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      maxZoom: 17,
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.addControl(new maplibregl.AttributionControl({ compact: false }), "top-left");
    this.map.on("style.load", () => this.addRoads());
    this.dark.addEventListener("change", () => this.map.setStyle(this.style()));
    this.map.on("click", (e) => {
      if (!this.map.getLayer("roads")) return;
      // Fingers are wide and road lines are thin, so search a box around the tap.
      const { x, y } = e.point;
      const hits = this.map.queryRenderedFeatures([[x - 14, y - 14], [x + 14, y + 14]], { layers: ["roads"] });
      const best = hits.sort((a, b) => b.properties.score - a.properties.score)[0];
      if (best) this.onPick(best.properties.id);
    });
    this.map.on("mousemove", "roads", () => (this.map.getCanvas().style.cursor = "pointer"));
    this.map.on("mouseleave", "roads", () => (this.map.getCanvas().style.cursor = ""));
  }

  private style() {
    return STYLES + (this.dark.matches ? "dark" : "positron");
  }

  private data(): FeatureCollection {
    return {
      type: "FeatureCollection",
      features: this.roads.map((r) => ({
        type: "Feature",
        properties: { id: r.id, score: r.score },
        geometry: { type: "LineString", coordinates: r.line },
      })),
    };
  }

  /** Redraw line widths after scores change. */
  updateScores() {
    this.map.getSource<maplibregl.GeoJSONSource>("roads")?.setData(this.data());
  }

  private addRoads() {
    const color = COLORS[this.dark.matches ? "dark" : "light"];
    // Draw above the base roads but below place and road names.
    const labels = this.map.getStyle().layers.find((l) => l.type === "symbol" && !/^water_name|oneway/.test(l.id))?.id;
    this.map.addSource("roads", {
      type: "geojson",
      data: this.data(),
      // Lets the chosen road be drawn from one end to the other.
      lineMetrics: true,
    });
    if (this.dark.matches) {
      // The stock dark style prints town names too dim to read outdoors.
      for (const l of this.map.getStyle().layers) if (l.id.startsWith("place_")) this.map.setPaintProperty(l.id, "text-color", "#b9bec4");
    }
    const layout = { "line-cap": "round", "line-join": "round" } as const;
    this.map.addLayer({
      id: "roads", type: "line", source: "roads", layout,
      // Better roads are drawn thicker.
      paint: { "line-color": color.road, "line-width": ["interpolate", ["linear"], ["zoom"], 7, ["interpolate", ["linear"], ["get", "score"], 35, 1.5, 90, 3.5], 12, ["interpolate", ["linear"], ["get", "score"], 35, 3, 90, 6]] },
    }, labels);
    this.map.addLayer({
      id: "selected-casing", type: "line", source: "roads", layout,
      paint: { "line-color": color.casing, "line-width": 13 },
    }, labels);
    this.map.addLayer({
      id: "selected", type: "line", source: "roads", layout,
      paint: { "line-color": color.road, "line-width": 7 },
    }, labels);
    this.paint();
    if (this.undrawn) this.draw();
  }

  private paint() {
    if (!this.map.getLayer("selected")) return;
    const { shown, selected } = this;
    this.map.setPaintProperty("roads", "line-opacity",
      selected ? 0.35 : shown ? ["case", ["in", ["get", "id"], ["literal", shown]], 1, 0.3] : 1);
    for (const layer of ["selected", "selected-casing"]) this.map.setFilter(layer, ["==", ["get", "id"], selected]);
  }

  /** Emphasise these roads, or all of them when null. */
  emphasise(ids: string[] | null) {
    this.shown = ids;
    this.paint();
  }

  select(id: string) {
    const fresh = id !== this.selected;
    this.selected = id;
    this.paint();
    if (!fresh) return;
    this.undrawn = id !== "";
    this.draw();
  }

  /** Draw the chosen road from its start to its end. */
  private draw() {
    cancelAnimationFrame(this.drawing);
    if (!this.map.getLayer("selected")) return;
    if (!this.undrawn || motion() === "off") return this.reveal(1);
    this.undrawn = false;
    const time = byStrength(1700, 850);
    // The view starts moving first, so the road is drawn where it will be looked at.
    const start = performance.now() + 200;
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / time));
      this.reveal(eased(t));
      if (t < 1) this.drawing = requestAnimationFrame(step);
    };
    step(start);
  }

  private reveal(part: number) {
    const color = COLORS[this.dark.matches ? "dark" : "light"];
    for (const [layer, paint] of [["selected", color.road], ["selected-casing", color.casing]]) {
      if (!this.map.getLayer(layer)) return;
      this.map.setPaintProperty(layer, "line-gradient", part < 1 ? ["step", ["line-progress"], paint, Math.max(part, 0.0001), "rgba(0,0,0,0)"] : undefined);
    }
  }

  private fit(bounds: maplibregl.LngLatBoundsLike, padding: Padding, maxZoom = 14) {
    this.map.fitBounds(bounds, { padding, maxZoom, duration: motion() === "off" ? 0 : 700 });
  }

  fitState(padding: Padding) {
    this.fit(NEW_HAMPSHIRE, padding);
  }

  fitLines(lines: Point[][], padding: Padding) {
    const bounds = new maplibregl.LngLatBounds();
    for (const line of lines) for (const p of line) bounds.extend(p);
    this.fit(bounds, padding);
  }

  showUser(at: Point) {
    if (!this.marker) {
      const dot = document.createElement("div");
      dot.className = "me";
      dot.setAttribute("aria-label", "Your location");
      this.marker = new maplibregl.Marker({ element: dot }).setLngLat(at).addTo(this.map);
    }
    this.marker.setLngLat(at);
  }

  resize() {
    this.map.resize();
  }
}
