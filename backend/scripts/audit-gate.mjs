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
  // Strapi's own zod 4 is already patched (Strapi 5.65 pins 4.6.7); zod 3 is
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
  // domutils 2: excessive CPU use on deeply nested documents and feeds. The only path is
  // html-webpack-plugin → pretty-error → renderkid, which formats webpack's own error messages
  // while the admin panel is built (checked 2026-12-22 with `npm ls domutils`) — it never sees a
  // visitor's data. The fix exists only in domutils 4.1, a major renderkid does not accept.
  // Remove when `npm ls domutils` shows no 2.x.
  'GHSA-42h4-gpjh-8xhf': 'domutils 2 — formats webpack build errors only',
  'GHSA-67qx-9g9r-35qr': 'domutils 2 — formats webpack build errors only',
  // html-minifier-terser: quadratic time on crafted HTML, and escaped template delimiters that
  // come out decoded. It runs only in `strapi build`: html-webpack-plugin shrinks the admin panel's
  // one index.html, which Strapi generates itself — nobody else's text is in it, and no template
  // engine reads the result. `strapi start` does not load it (checked 2027-01-01). No fixed release
  // exists (8.0.0, the newest, is affected). Remove when `npm ls html-minifier-terser` shows a
  // version above the advisories' range.
  'GHSA-8hjf-fpv2-qp3w': 'html-minifier-terser — shrinks the admin index.html at build time only',
  'GHSA-fqqw-8w82-9whr': 'html-minifier-terser — shrinks the admin index.html at build time only',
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
