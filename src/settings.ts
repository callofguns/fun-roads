import checkIcon from "lucide-static/icons/check.svg?raw";
import { roadPicture } from "./alive";
import { h, icon } from "./dom";
import { motion, setMotion, type Motion } from "./motion";
import type { Road } from "./roads";

const CHOICES: [Motion, string, string][] = [
  ["playful", "Playful", "Bigger, longer and a little bouncy"],
  ["smooth", "Smooth", "Short and calm"],
  ["off", "Off", "Nothing moves by itself and the car stays parked"],
];

/** Settings for this phone. The road above the choices shows what each one does. */
export function settingsPanel(road: Road): HTMLElement {
  const preview = h("div", { class: "preview" });
  const draw = () => preview.replaceChildren(roadPicture(road.line, 340, 130).el);
  draw();
  return h("fieldset", { class: "settings" },
    h("legend", {}, "Animations"),
    preview,
    h("div", { class: "choices" }, ...CHOICES.map(([value, name, about]) =>
      h("label", { class: "choice" },
        h("input", { type: "radio", name: "motion", value, ...(value === motion() ? { checked: "" } : {}), change: () => {
          setMotion(value);
          draw();
        } }),
        h("span", {}, h("span", { class: "choice-name" }, name), h("span", { class: "choice-about" }, about)),
        icon(checkIcon),
      ))),
  );
}
