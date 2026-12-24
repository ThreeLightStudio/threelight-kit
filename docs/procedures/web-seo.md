# Procedure: web SEO and GEO

How to set up, audit and verify search engine optimization (SEO) and generative engine optimization (GEO) for a repository's public website, landing page or documentation site.

It applies only where a repository ships a public web surface that benefits from search discovery. Libraries, CLIs and private apps without a public website are left alone; do not add SEO work unasked.

Keep repository-specific origins, search queries, competitor comparisons, verification tokens and IndexNow keys inside the owning repository or deployment environment, never in shared conventions.

## 1. Decide scope before writing code

Settle four boundaries before editing templates or build scripts:

1. **Demand gate.** Do not generate thin keyword pages before the product or topic has real user questions worth answering. Start with accurate core pages and expand from real search queries after launch.
2. **Language and URL strategy.** Choose between one canonical language URL (with optional client-side translation, accepting that search engines will not index the secondary language) and static localized routes (such as `/` and `/ko/...`). Whenever secondary-language content is maintained and search traffic in that language matters, pre-render static localized routes rather than relying on a client-side toggle.
3. **Public site vs. private app crawler boundary.** On a public marketing, product or editorial site that relies on discovery, allow search bots, AI search/grounding bots and AI training crawlers unless the owner has a specific reason to block training bots and explicitly accepts lost AI grounding (for example from `Google-Extended` blocks or `bingbot: noarchive`). Keep signed-in or private application surfaces strictly separated: `noindex`, training and AI-search crawlers blocked, and user-triggered fetchers limited to explicit public share paths.
4. **Build output boundary.** Build the public website into its own output directory so extension, desktop or internal app entry points are never published with the site, and website files never leak into app packages.

## 2. Build-time HTML, metadata and multilingual parity

- **Static HTML first.** Render full HTML for every public route at build time so the headline, product summary, conditions or pricing, FAQ and primary links are readable with JavaScript disabled. When hydrating a client app, derive the initial locale and state from the route URL so the first client render matches static HTML with zero hydration warnings or root remounts.
- **Strict origin guard.** Require an explicit production HTTPS origin environment variable (for example `*_SITE_ORIGIN`) for public builds. Reject missing values, paths, queries, hashes, credentials and placeholder domains (`example.test`) in production output.
- **Canonical and `hreflang`.** Emit an absolute `<link rel="canonical">` on every indexable route. On static multilingual sites, emit reciprocal `hreflang` links for every supported locale plus `x-default` pointing to the default language, along with matching `<html lang>`, `og:locale` and `og:locale:alternate`. Never point multiple `hreflang` tags at the same single URL.
- **Separate visible headings from SERP metadata.** Keep on-page `<h1>` and `Article.headline` natural and honest while tuning `<title>` and `<meta name="description">` for search snippets:
  - `<title>`: front-load the product or topic name; aim for `<= 60` characters in English and `<= 55` characters in Korean.
  - `<meta name="description">`: write a complete sentence; aim for `130–155` characters in English and `110–150` characters in Korean (never exceed `160` characters).
- **Share cards and icons.** Generate `1200×630` PNG Open Graph share cards per locale with `twitter:card` set to `summary_large_image` on landing, pricing, index and content pages. Low-priority legal pages may fall back to a `512×512` icon with `summary`. Serve `/favicon.ico` (`200`) alongside `/favicon.svg` and a `192×192` PNG `rel="icon"`.

## 3. Discovery files, redirects and hosting headers

- **`robots.txt`.** Match the chosen crawler policy, include regional and AI search bots relevant to the audience (such as `Googlebot`, `Bingbot`, `Yeti`, `OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot`) and end with an absolute `Sitemap: <origin>/sitemap.xml` line.
- **`sitemap.xml`.** List verified production URLs only. Include `<xhtml:link rel="alternate" hreflang="..." href="..." />` on multilingual routes. Emit `<lastmod>` only from real content revision dates; never fabricate or bulk-stamp `lastmod` on every build.
- **`llms.txt` (GEO).** Provide a concise plain-text index of product facts, storage or privacy boundaries, pricing or licensing tiers, and links to main pages and guides (covering each static locale) so AI search systems ground accurately.
- **Real HTTP `404.html`.** Serve an actual HTTP `404` page with `X-Robots-Tag: noindex` (and no analytics beacon) for unknown paths rather than an SPA soft-404 returning `200`.
- **Host-scoped preview isolation.** On hosts that expose preview or worker subdomains (such as Cloudflare `*.workers.dev`), attach `X-Robots-Tag: noindex, nofollow` scoped strictly to the preview hostname pattern (`https://:worker.:account.workers.dev/*`). Verify that `noindex` never applies to the production origin.
- **Cache-Control hygiene and security headers.**
  - Apply `Cache-Control: public, max-age=31536000, immutable` only to content-hashed assets (for example hashed `/assets/*` or `/fonts/*`). Never mark unhashed paths `immutable`.
  - Give unhashed images, icons and explicit `share-card.png` paths bounded revalidation caching (such as `public, max-age=86400, stale-while-revalidate=604800`). List exact share-card paths rather than broad wildcards that could cache HTML routes.
  - Send `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`.
- **Redirects (`_redirects`).** Emit explicit `301` redirects for legacy language prefixes (such as `/en/*` to `/*`) and retired public paths.

## 4. Structured data, internal linking and GEO honesty

- **Global entity JSON-LD.** Emit an `Organization` node (with stable `@id` and `sameAs` links) on every public page and reference it from `WebSite.publisher`, `SoftwareApplication.publisher` and `Article.publisher`. Add `BreadcrumbList` on subpages and set `inLanguage` to match each route's locale.
- **Strict honesty rule.** Every structured-data claim must match visible text on the page. Never emit fabricated `AggregateRating`, fake `Review`, unverified prices or offers, or unshipped capabilities presented as live.
- **Grounded FAQ.** Answer the questions users and AI search engines actually ask—including current limitations, privacy/storage boundaries and when another tool fits better—rather than stuffing keywords.
- **Balanced internal link graph.** When the site includes guides, documentation or wiki articles, keep orphaned articles at zero. Use a deterministic related-links pass (explicit links, then same topic, lowest inbound link count, shared tags, and an orphan-rescue swap when needed) so every article receives inbound links from peer pages.

## 5. Performance and Core Web Vitals

- **Route-level bundle splitting.** Split JavaScript and CSS by route (home, pricing, legal, 404, content index, content detail) so visitors and crawlers do not download code, copy or styles for other routes. Keep `<link rel="modulepreload">` entries aligned with emitted chunk maps.
- **Locale- and page-scoped font CSS.** CJK variable or serif `@font-face` declarations can account for nearly half of a site's CSS. Split font stylesheets by locale and page type, stripping unused CJK unicode ranges from non-CJK routes while keeping only the minimal code points needed by a language switcher (if any).

## 6. Automated checks in the repository

Keep the technical baseline in the repository's `verify` suite so regressions fail locally and in CI:

| Area | What to assert |
| --- | --- |
| Origin & build isolation | Missing or placeholder origin fails the public build; private/app entry points are absent from the public output |
| Static HTML & metadata | Every public route emits non-empty HTML without JS, `<html lang>`, canonical URL, `<title>` and `<meta description>` within length caps, and localized share-card URLs (`1200×630` + `summary_large_image` on core/content routes) |
| Discovery & headers | `robots.txt` matches crawler policy, `sitemap.xml` matches canonical routes with reciprocal `hreflang` and no fake `lastmod`, `llms.txt` lists live routes, preview host `noindex` does not affect production, and unhashed assets are not `immutable` |
| Schema & internal links | JSON-LD parses cleanly, matches route locale, omits forbidden fabricated fields (`AggregateRating`, fake `Review`), and content sections have zero orphaned pages |
| Bundles & fonts | Locale-specific font CSS excludes unused CJK ranges on non-CJK routes and route chunks stay separated |

## 7. Live audit, search registration and post-launch iteration

Passing local `verify` confirms build output, not live deployment or indexing. Do not mark a site deployed or indexed until live checks run against production.

1. **Live HTTP matrix.** Probe production without auto-following redirects: canonical `https://` (`200`), `www.` and `http://` (`301`), legacy/retired routes (`301`), unknown path (real `404` + `noindex`), `/robots.txt`, `/sitemap.xml`, `/llms.txt`, `/favicon.ico` (`200`), preview/worker host (`X-Robots-Tag: noindex, nofollow`), production host (no `noindex`), and `Cache-Control` on HTML vs. hashed and unhashed assets.
2. **Live HTML, asset and browser check.** Parse every live URL in the sitemap to verify `<title>`/`description` lengths, canonical and `hreflang` reciprocity, actual OG image dimensions (`1200×630`) and `200` status, JSON-LD validity, heading hierarchy and inbound link counts. Open representative routes in a headless browser to confirm zero console or hydration errors and only expected locale font requests.
3. **One-time registration and off-page alignment.**
   - Verify the property and submit `sitemap.xml` in Google Search Console.
   - When serving Korean routes, register the domain and submit `sitemap.xml` in Naver Search Advisor (prefer DNS TXT verification so no rebuild is required, or supply the verification meta tag via a build-time environment variable—never hardcode placeholder tokens).
   - Submit IndexNow notifications if configured.
   - Align public links across repository About/Topics, extension or app store listings (homepage and privacy URLs), and relevant product directories.
4. **Observe before expanding.** Check live AI search grounding (`site:<domain>`) and real Search Console queries after indexing settles. Add high-intent guide or comparison pages based on observed questions rather than unverified keyword guesses.
