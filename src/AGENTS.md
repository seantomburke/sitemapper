# Source and test guidance

Read this file when changing the implementation or tests.

## Implementation

- The main `Sitemapper` implementation is in `assets/sitemapper.js`.
- `fetch()` is the public entry point; `parse()` handles requests and XML parsing, while `crawl()` follows sitemap indexes recursively.
- HTTP requests use `got` with configurable timeout and retry behavior. Proxy support uses `hpagent`.
- HTTP content encoding is handled by `got`; raw `.gz` sitemap files are detected by magic bytes and decompressed with `zlib.gunzipSync`.
- Requests and decompression are in `assets/request.js`. In Cloudflare Workers, `assets/request.workerd.js` replaces it through `imports` in `package.json`. Both must return the same results and errors, which `tests/workerd.test.ts` checks. Don't statically import Node.js modules in other files, or Workers can't load the package.
- `fast-xml-parser` parses XML and is configured to preserve sitemap and URL entries as arrays.
- `p-limit` controls sitemap-index request concurrency; the default is 10.
- URL exclusions use regex patterns; `lastmod` filtering occurs during crawling.

## Tests

- Tests are TypeScript under `tests/` and compile into `lib/tests/` during `npm run build`.
- `npm run test:js` runs compiled tests; `npm run test:ts` checks test types.
- Unit tests cover core behavior and edge cases. Integration tests may fetch real sitemap URLs.
- Preserve coverage thresholds: 74% branches, 75% lines and statements, and 60% functions.
- CI runs on Node 18, 20, 22, and 24.

Don't change parsing or request behavior without updating relevant tests. Instead add or adjust focused cases for the changed behavior. Because sitemap formats and network failures have important edge cases.
