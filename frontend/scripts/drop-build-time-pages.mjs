/**
 * Removes from the standalone output the pages `next build` rendered WITHOUT
 * Strapi, so the image never serves them (run by the Dockerfile, after the
 * build).
 *
 * Why: the image is built with no Strapi (`fetchStrapi()` falls back to empty
 * data), and every page with `revalidate` still gets baked at build time —
 * `/zespol` and `/galeria` with "… jest w przygotowaniu — zajrzyj tu wkrótce".
 * Next serves such a copy to the FIRST visitor after a deploy
 * (stale-while-revalidate: old copy now, fresh one in the background) and only
 * the next one sees the content. The image-cache volume on `.next/cache` does
 * not help: Next 16.5 keeps regenerated pages in `.next/server`, inside the
 * container, so every deploy starts from the build-time copies again. Found
 * 10.12.2026, after the same bug showed on abcwspinania's production.
 *
 * With the copy gone, Next renders the page on the first request
 * (`x-nextjs-cache: MISS`) and caches it as before — measured on Next 16.5.0.
 * Routes with `initialRevalidateSeconds: false` (icons, `og`, robots,
 * sitemap) do not read Strapi and stay. So would a page with `revalidate` and
 * `dynamicParams = false` (none today): without its files Next answers 404.
 *
 * Fails the build when the files are not where expected — a Next upgrade that
 * moves them must not make this script silently do nothing.
 *
 * Usage: node scripts/drop-build-time-pages.mjs <path to .next/standalone>
 */
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const standalone = process.argv[2];
if (!standalone) {
  console.error("Usage: node scripts/drop-build-time-pages.mjs <.next/standalone>");
  process.exit(1);
}

const manifest = JSON.parse(
  readFileSync(join(standalone, ".next", "prerender-manifest.json"), "utf8"),
);
const appDir = join(standalone, ".next", "server", "app");

const dropped = [];
const kept = [];
for (const [route, { initialRevalidateSeconds, srcRoute }] of Object.entries(manifest.routes)) {
  if (typeof initialRevalidateSeconds !== "number") continue;
  // `dynamicParams = false` (`fallback: false`): Next answers 404 for any
  // parameter without a prerendered file, so removing it would break the page
  // instead of refreshing it. The site would rather show a stale copy than a 404.
  if (manifest.dynamicRoutes?.[srcRoute]?.fallback === false) {
    kept.push(route);
    continue;
  }

  const base = join(appDir, route === "/" ? "index" : route.slice(1));
  const body = [".html", ".body"].find((ext) => existsSync(base + ext));
  if (!body) {
    console.error(`No prerendered file for ${route} (${base}.html / .body) — has Next moved them?`);
    process.exit(1);
  }
  for (const ext of [".html", ".body", ".rsc", ".meta", ".segments", ".prefetch.rsc"]) {
    rmSync(base + ext, { recursive: true, force: true });
  }
  dropped.push(route);
}

if (dropped.length === 0) {
  console.error("No page with `revalidate` in prerender-manifest.json — has the layout lost it?");
  process.exit(1);
}
console.log(`Dropped build-time copies of ${dropped.length} pages: ${dropped.join(" ")}`);
if (kept.length > 0) {
  console.log(`Kept (dynamicParams = false, would 404 without them): ${kept.join(" ")}`);
}
