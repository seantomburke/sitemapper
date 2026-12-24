# Repository guidance

This is an ES module Node.js project that parses XML sitemaps. Follow these instructions when changing code or documentation.

## Project map

- `src/assets/` contains the implementation; `lib/` is generated output.
- `src/tests/` contains TypeScript tests, compiled to `lib/tests/` before JavaScript tests run.
- `bin/` contains the command-line interface.
- `README.md` documents the public API and user-facing behavior.
- Read `src/AGENTS.md` before changing implementation or tests; it holds subsystem-specific details.
- Read `bin/AGENTS.md` before changing CLI behavior.

## Setup and commands

```bash
npm install
npm run build
npm test
npm run test:js       # Requires a prior build
npm run test:ts
npm run test:coverage
npm run lint
npm run lint:eslint
npm run lint:prettier
npm run lint:prettier:fix
npm run lint:spell
node bin/sitemapper.js https://example.com/sitemap.xml
npx sitemapper https://example.com/sitemap.xml
```

`npm test` builds, runs JavaScript tests and TypeScript checks, then runs linting. Tests may contact real sitemap hosts, so external outages can cause intermittent failures.

## Fast local test

After `npm run build`, run this focused test from one compiled test file; it avoids network-dependent cases and finishes in seconds:

```bash
npx mocha ./lib/tests/coverage.test.js --grep "should properly get and set timeout"
```

## Build notes

- Babel compiles source ES modules for browser targets; TypeScript compiles test files.
- `c8` provides coverage instrumentation during coverage runs.
- The package entry point is the compiled `lib/assets/sitemapper.js`; build before testing or packaging changes.
- `jsr.json` publishes `src/assets/` to JSR with the same version as npm. Map every `#` import from `package.json` there too, because `lib/` isn't part of that package.
- The project requires Node.js 18 or newer.
- Use `npm run clean` to remove generated output before a fresh build.
- Run `npm run lint:spell` after documentation edits to check project terminology.
- Run `npm test` before proposing code changes for review.

## Change guidance

- Don't edit files under `lib/`. Instead change their sources under `src/` and run the build. Because `lib/` is generated output and is ignored by Git.
- Don't add packages casually. Instead prefer existing dependencies and explain new runtime dependencies. Because the published package should stay lean.
- Don't change public behavior without updating `README.md` and `sitemapper.d.ts` when types are affected. Instead keep examples and types aligned with the implementation. Because users rely on both as the API contract.
- Don't use deprecated `getSites()`. Instead use the supported `fetch()` API. Because `getSites()` remains only for backward compatibility.
- Don't treat failures from external sitemap hosts as deterministic code failures. Instead inspect the failure and retry when appropriate. Because integration tests depend on third-party availability.
- Don't create side effects in GitHub Actions without an existence check. Instead make tags, releases, and publishes safe to rerun. Because workflows may be retried.

## Cross-session continuity

For work that spans sessions, keep current decisions and next steps in a root `PLAN.md` or `HANDOFF.md`. Read an existing one before continuing and update it when the state changes; omit these files when no handoff is active.

## Security and local settings

Don't commit credentials or local overrides. Instead keep secrets in ignored `.env` files and personal Claude settings in ignored `.claude/settings.local.json` or `CLAUDE.local.md`. Because those values must remain machine-local.
