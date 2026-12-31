// The built site with a working API, for trying ratings on this computer.
// Ratings are kept in memory, and Google is replaced: any email works as the sign-in.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname } from "node:path";
import { createTestApp } from "./testing.js";

const port = Number(process.env.PORT ?? 4173);
const site = `http://localhost:${port}`;
const { app } = await createTestApp(site);
/** @type {Record<string, string>} */
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };

createServer(async (req, res) => {
  const { pathname } = new URL(req.url ?? "/", site);
  if (!pathname.startsWith("/api/")) {
    try {
      const file = pathname === "/" ? "/index.html" : pathname;
      if (file.includes("..")) throw new Error("Outside the site");
      const data = readFileSync(new URL(`../dist${file}`, import.meta.url));
      return res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" }).end(data);
    } catch {
      return res.writeHead(404).end("Not found");
    }
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const headers = new Headers(Object.entries(req.headers).map(([k, v]) => [k, String(v)]));
  const response = await app(new Request(site + req.url, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined }));
  let text = await response.text();
  // Skip Google: go straight back with a made-up account.
  if (pathname === "/api/auth/sign-in/social" && response.ok) {
    const state = new URL(JSON.parse(text).url).searchParams.get("state");
    text = JSON.stringify({ url: `${site}/api/auth/callback/google?code=${process.env.EMAIL ?? "driver@example.com"}&state=${state}` });
  }
  for (const [k, v] of response.headers) if (!["set-cookie", "content-length"].includes(k)) res.setHeader(k, v);
  res.setHeader("set-cookie", response.headers.getSetCookie());
  res.writeHead(response.status).end(text);
}).listen(port, () => console.log(`Fun Roads is at ${site}`));
