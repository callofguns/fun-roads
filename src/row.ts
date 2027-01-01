import snowIcon from "lucide-static/icons/snowflake.svg?raw";
import starIcon from "lucide-static/icons/star.svg?raw";
import { h, icon, shape } from "./dom";
import { drivers, type Summary } from "./ratings";
import { between, formatMiles, roadMiles, shapePath, type Road } from "./roads";

export const place = (road: Road) => [road.ref, between(road)].filter(Boolean).join(", ");

export function facts(road: Road, miles: number | null): string {
  const parts = [roadMiles(road), `${road.minutes} min`];
  if (miles !== null) parts.push(miles < 0.1 ? "You're here" : `${formatMiles(miles)} away`);
  if (road.flags.includes("toll")) parts.push("Toll");
  return parts.join(" · ");
}

export const ratingLine = (rated: Summary | undefined) =>
  rated && h("span", { class: "row-rating" }, icon(starIcon), `${rated[0].toFixed(1)} from ${drivers(rated[1])}`);

export function row(road: Road, miles: number | null, rated: Summary | undefined) {
  return h("li", {},
    h("a", { class: "row", href: `#${road.id}` },
      shape(shapePath(road.line, 44, 5), 44),
      h("span", { class: "row-text" },
        h("span", { class: "row-name" }, road.name),
        h("span", { class: "row-place" }, place(road)),
        h("span", { class: "row-facts" }, facts(road, miles)),
        ratingLine(rated),
      ),
      h("span", { class: "row-score", "aria-label": `Score ${road.score}` }, String(road.score)),
    ),
  );
}

export const note = (text: string) => h("p", { class: "note" }, icon(snowIcon), text);
