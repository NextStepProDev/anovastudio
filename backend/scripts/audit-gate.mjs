/**
 * The blocking `npm audit` gate for the backend (CI, and `npm run audit` locally):
 * production dependencies, high and critical — minus the advisories listed below.
 *
 * Until 2026-11-19 the backend audit ran with `continue-on-error`, so it guarded
 * nothing: 30 high advisories in Strapi's tree sat there unnoticed. `npm audit` alone
 * knows only "all or nothing", hence this list. Every entry must say why it cannot be
 * reached in the running CMS and WHEN to remove it. An entry that no longer matches any
 * finding fails the gate too (STALE), so a fixed advisory cannot stay excused.
 *
 * Same script as in abcwspinania (web/scripts/audit-gate.mjs).
 */
import { execFileSync } from 'node:child_process'

const ACCEPTED = {
  // zod 3: memory exhaustion when validating oversized constrained collections.
  // Strapi's own zod 4 is patched through `overrides` (zod@4.4.3 → 4.6.7); zod 3 is
  // left only under koa-body 6 and koa-session 7, and both use it solely to validate
  // their OWN options, once, at startup (`KoaBodyMiddlewareOptionsSchema.parse(options)`,
  // `SessionOptions.parse(options)`) — never request data. The fix exists only in zod 4,
  // a major those packages do not accept. Remove when `npm ls zod` shows no 3.x.
  'GHSA-mrhx-c7xc-m3w5': 'zod 3 — only koa-body/koa-session options, never request data',
  // react-router 6: polynomial-time ReDoS in matchPath/matchRoutes on a crafted trailing-slash path.
  // React Router runs only inside the admin panel bundle, in the browser — no file under
  // @strapi/*/dist/server imports it (checked 2026-12-03) — so the worst case is a frozen tab for
  // whoever opens a crafted /admin link; the server and the data are out of reach. The fix exists
  // only in react-router 7, which the Strapi 5 admin does not support (it is built on v6).
  // Remove when `npm ls react-router` shows 7.18.3 or later.
  'GHSA-x8j4-g9rr-8j87': 'react-router 6 — admin panel in the browser only, never server-side',
  // tar 7: a batch of extraction/parsing flaws, all triggered by a crafted ARCHIVE. tar has two
  // users here and both are terminal commands: `strapi import` (@strapi/data-transfer file source,
  // tar.Parser) and `strapi deploy` to Strapi Cloud (@strapi/cloud-cli, packing). Neither is reachable
  // over HTTP, and backups go through pg_dump, not `strapi import` — an attack needs someone on the
  // server to import a planted file. The fix is tar 8 only, and it is NOT a drop-in: with tar 8.1.0
  // forced through `overrides`, `strapi import` hung forever with no output, while tar 7.5.22 imported
  // the same archive in seconds (tested 2026-12-03). Three more tar 7 DoS advisories (memory/CPU
  // exhaustion on a crafted archive) joined on 2026-12-07 — same users, same reasoning. Remove when
  // `npm ls tar` shows 8.x pulled in by Strapi itself — then retest `strapi import` before trusting it.
  ...Object.fromEntries(
    [
      'GHSA-25mm-r35j-6hgm', 'GHSA-343g-5v7x-x325', 'GHSA-3wwj-8j6r-q339', 'GHSA-4pf9-5fpx-xmr6',
      'GHSA-5qxq-cgm8-6j7r', 'GHSA-6wwr-g865-f46r', 'GHSA-72fp-85cc-g945', 'GHSA-7c32-79xj-j3jp',
      'GHSA-9239-v992-p74f', 'GHSA-98v3-7xjr-fg83', 'GHSA-9hmx-4f52-v64x', 'GHSA-ffhw-4r4q-5cwv',
      'GHSA-gvrf-jx37-rjv5', 'GHSA-hqgx-p3r3-2cfg', 'GHSA-jmj2-9c5q-vw73', 'GHSA-mhqm-9wj8-w7r4',
      'GHSA-mpg7-vg3p-wc3m', 'GHSA-ph3c-p786-j4rp', 'GHSA-qv2w-fc3h-pm27', 'GHSA-rgjp-p5j7-w36x',
      'GHSA-wpwg-r92p-fjjh', 'GHSA-xm6h-2993-3ch9',
    ].map((id) => [id, 'tar 7 — only `strapi import`/`strapi deploy` CLI on a local archive; tar 8 breaks import']),
  ),
}

const BLOCKING = new Set(['high', 'critical'])

let report
try {
  report = execFileSync('npm', ['audit', '--omit=dev', '--json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
} catch (error) {
  // npm audit exits 1 whenever it finds anything; the JSON is still on stdout.
  report = error.stdout
}
const parsed = JSON.parse(report)
// Registry unreachable: npm prints `{ "error": … }` and no findings. Without this check
// every accepted entry would show as STALE — a red gate telling you to delete the
// exception instead of to retry.
if (parsed.error || !parsed.vulnerabilities) {
  console.error('npm audit did not run:', parsed.message || parsed.error?.summary || report)
  process.exit(1)
}

const advisories = new Map()
for (const entry of Object.values(parsed.vulnerabilities)) {
  for (const via of entry.via) {
    if (typeof via !== 'object') continue // "vulnerable through another package"
    const id = via.url?.split('/').pop() ?? `${via.name}#${via.source}`
    advisories.set(id, { name: via.name, severity: via.severity, title: via.title, url: via.url })
  }
}

const blocking = [...advisories].filter(([id, a]) => BLOCKING.has(a.severity) && !ACCEPTED[id])
const stale = Object.keys(ACCEPTED).filter((id) => !advisories.has(id))

for (const [id, reason] of Object.entries(ACCEPTED)) {
  if (advisories.has(id)) console.log(`accepted  ${id}  ${reason}`)
}
for (const [, a] of blocking) {
  console.error(`BLOCKING  ${a.severity}  ${a.name}: ${a.title}\n          ${a.url}`)
}
for (const id of stale) {
  console.error(`STALE     ${id} is no longer reported — remove it from ACCEPTED in scripts/audit-gate.mjs`)
}

if (blocking.length || stale.length) process.exit(1)
console.log(`npm audit gate passed (${advisories.size} advisories, none blocking)`)
