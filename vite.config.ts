import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type Plugin } from "vite";

/** Writes the service worker last, once every built file name is known. */
function serviceWorker(): Plugin {
  let out = "";
  return {
    name: "service-worker",
    apply: "build",
    configResolved: (config) => void (out = config.build.outDir),
    closeBundle() {
      const files = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile() && f.name !== "sw.js")
        .map((f) => join(f.parentPath, f.name).slice(join(out).length).replaceAll("\\", "/"))
        .sort();
      const source = readFileSync("src/sw.js", "utf8");
      const hash = createHash("sha256").update(source);
      for (const f of files) hash.update(f).update(readFileSync(join(out, f)));
      const urls = files.map((f) => (f === "/index.html" ? "/" : f));
      writeFileSync(
        join(out, "sw.js"),
        source.replace("__VERSION__", hash.digest("hex").slice(0, 12)).replace('["__FILES__"]', JSON.stringify(urls)),
      );
    },
  };
}

export default defineConfig({ plugins: [serviceWorker()], build: { chunkSizeWarningLimit: 1200 } });
